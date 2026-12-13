#!/usr/bin/python3
"""Stage Director on-demand runners for this Mac. One tick, then exit.

launchd runs this every 60 s (net.webdevs.stagedirector-ondemand). Nothing waits between ticks:
no Runner.Listener runs unless a job is queued for one of our labels.

Each tick:
  1. For each repo in ondemand.json: list queued + in-progress workflow runs (ETag-cached, so an
     unchanged list is a 304 that costs no rate limit), then the jobs of those runs (also cached).
  2. A queued job whose labels we serve -> ask GitHub for a single-use JIT runner config and start
     ONE runner: a Docker container (`docker` kind) or the native macOS runner (`native` kind, at
     background priority: taskpolicy -b + nice). The runner takes one job and exits.
  3. Reap: a runner that is gone is forgotten; one alive > IDLE_KILL_S that GitHub says is not busy
     (it never got a job) is stopped and deleted, so no idle Listener survives a tick for long.
  4. Write ~/.stagedirector/ondemand.json (heartbeat + labels served) for the dashboard.

Token: `gh auth token` (the account gh is signed in as); never passed to a runner.
Log: ./state/ondemand.log (one line per start/stop; nothing on an empty tick).
"""
import json, os, subprocess, sys, time, urllib.request, urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
STATE = os.path.join(HERE, "state")
CONF = os.path.join(HERE, "ondemand.json")
HEARTBEAT = os.path.expanduser("~/.stagedirector/ondemand.json")
API = "https://api.github.com"
IDLE_KILL_S = int(os.environ.get("SD_ONDEMAND_IDLE_KILL_S", 8 * 60))  # started but never busy this long -> stop it
MAX_AGE_S = 4 * 3600          # hard stop for a runner, whatever it is doing
DRY = os.environ.get("SD_ONDEMAND_DRY") == "1"
os.environ["PATH"] = "/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"


def log(msg):
    with open(os.path.join(STATE, "ondemand.log"), "a") as f:
        f.write(time.strftime("%Y-%m-%dT%H:%M:%S ") + msg + "\n")


def token():
    return subprocess.run(["gh", "auth", "token"], capture_output=True, text=True, check=True).stdout.strip()


class GH:
    def __init__(self):
        self.tok = token()
        p = os.path.join(STATE, "etag-cache.json")
        self.cache_path = p
        try:
            self.cache = json.load(open(p))
        except Exception:
            self.cache = {}
        self.calls = 0

    def req(self, method, path, body=None, cached=False):
        url = path if path.startswith("http") else API + path
        h = {"Authorization": "Bearer " + self.tok, "Accept": "application/vnd.github+json",
             "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "sd-ondemand"}
        c = self.cache.get(url) if cached else None
        if c:
            h["If-None-Match"] = c["etag"]
        data = json.dumps(body).encode() if body is not None else None
        if data:
            h["Content-Type"] = "application/json"
        self.calls += 1
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data, h, method=method), timeout=20) as r:
                raw = r.read()
                out = json.loads(raw) if raw else None
                if cached and r.headers.get("ETag"):
                    self.cache[url] = {"etag": r.headers["ETag"], "body": out}
                return out
        except urllib.error.HTTPError as e:
            if e.code == 304 and c:
                return c["body"]
            raise

    def save(self):
        json.dump(self.cache, open(self.cache_path + ".tmp", "w"))
        os.replace(self.cache_path + ".tmp", self.cache_path)


def queued_jobs(gh, repo):
    """Queued self-hosted jobs of this repo: list of label sets (lower-case)."""
    runs = []
    for st in ("queued", "in_progress", "pending"):
        d = gh.req("GET", f"/repos/{repo}/actions/runs?status={st}&per_page=30", cached=True)
        runs += [r["id"] for r in d.get("workflow_runs", [])]
    out = []
    for rid in runs:
        d = gh.req("GET", f"/repos/{repo}/actions/runs/{rid}/jobs?filter=latest&per_page=100", cached=True)
        for j in d.get("jobs", []):
            labels = {l.lower() for l in j.get("labels", [])}
            if j.get("status") == "queued" and "self-hosted" in labels:
                out.append(labels)
    # Drop cache entries for runs that are no longer listed (keeps the file small).
    keep = {f"{API}/repos/{repo}/actions/runs/{r}/jobs?filter=latest&per_page=100" for r in runs}
    for k in [k for k in gh.cache if k.startswith(f"{API}/repos/{repo}/actions/runs/") and "/jobs?" in k and k not in keep]:
        del gh.cache[k]
    return out


def records():
    d = os.path.join(STATE, "running")
    os.makedirs(d, exist_ok=True)
    out = []
    for n in os.listdir(d):
        try:
            out.append(json.load(open(os.path.join(d, n))))
        except Exception:
            os.remove(os.path.join(d, n))
    return out


def forget(rec):
    p = os.path.join(STATE, "running", rec["name"] + ".json")
    if os.path.exists(p):
        os.remove(p)


def alive(rec):
    if rec["kind"].startswith("docker"):
        r = subprocess.run(["docker", "inspect", "-f", "{{.State.Running}}", rec["name"]], capture_output=True, text=True)
        return r.stdout.strip() == "true"
    try:
        os.kill(rec["pid"], 0)
        return True
    except OSError:
        return False


def stop(rec):
    if rec["kind"].startswith("docker"):
        subprocess.run(["docker", "rm", "-f", rec["name"]], capture_output=True)
    else:
        try:
            os.killpg(rec["pid"], 15)
        except OSError:
            pass


def reap(gh):
    now = time.time()
    for rec in records():
        if not alive(rec):
            forget(rec)
            try:  # a JIT runner deletes itself after its job; this covers one that died first
                gh.req("DELETE", f"/repos/{rec['repo']}/actions/runners/{rec['runner_id']}")
            except Exception:
                pass
            log(f"{rec['name']}: exited")
            continue
        age = now - rec["started"]
        # Ask GitHub every tick until the runner has taken a job (one call per such runner), so a
        # runner that holds a job is not counted as free: a job that waits on another job with the
        # same label (Loquio: deploy live waits on release.yml) gets a second runner within a tick.
        if age > 45 and not rec.get("was_busy"):
            try:
                busy = gh.req("GET", f"/repos/{rec['repo']}/actions/runners/{rec['runner_id']}").get("busy", False)
            except Exception:
                busy = False
            if busy:
                rec["was_busy"] = True
                json.dump(rec, open(os.path.join(STATE, "running", rec["name"] + ".json"), "w"))
        if (age > IDLE_KILL_S and not rec.get("was_busy")) or age > MAX_AGE_S:
            stop(rec)
            try:
                gh.req("DELETE", f"/repos/{rec['repo']}/actions/runners/{rec['runner_id']}")
            except Exception:
                pass
            forget(rec)
            log(f"{rec['name']}: stopped ({'too old' if age > MAX_AGE_S else 'idle, no job'} after {int(age)} s)")


def start(gh, repo, kind, spec):
    slug = repo.split("/")[1].lower()
    name = f"od-{slug}-{kind}-{int(time.time())}"
    labels = ["self-hosted"] + spec["labels"]
    if DRY:
        log(f"DRY: would start {name} {labels}")
        return
    jit = gh.req("POST", f"/repos/{repo}/actions/runners/generate-jitconfig",
                 {"name": name, "runner_group_id": 1, "labels": labels, "work_folder": "_work"})
    cfg, rid = jit["encoded_jit_config"], jit["runner"]["id"]
    rec = {"name": name, "repo": repo, "kind": kind, "runner_id": rid, "started": time.time(), "labels": labels}
    if kind.startswith("docker"):  # "docker", or "docker-<x>" for a second spec with other mounts
        cmd = ["docker", "run", "-d", "--rm", "--name", name, "--network", "bridge",
               "-e", "RUNNER_JITCONFIG", "--security-opt", "no-new-privileges:true", "--cap-drop", "ALL",
               "--memory", spec.get("memory", "3g"), "--memory-swap", spec.get("memory", "3g"),
               "--cpus", str(spec.get("cpus", 2)), "--pids-limit", "512", "--tmpfs", "/tmp",
               "--log-opt", "max-size=10m", "--log-opt", "max-file=3"]
        if spec.get("ssh"):
            cmd += ["-v", f"{spec['ssh']}:/home/runner/ssh-config:ro"]
        for v in spec.get("volumes", []):
            cmd += ["-v", v]
        for g in spec.get("group_add", []):  # e.g. 0 for /var/run/docker.sock (dolphin builds containers)
            cmd += ["--group-add", str(g)]
        for k, v in spec.get("env", {}).items():
            cmd += ["-e", f"{k}={v}"]
        cmd.append(spec.get("image", "stagedirector-runner:2.338.2"))
        r = subprocess.run(cmd, env={**os.environ, "RUNNER_JITCONFIG": cfg}, capture_output=True, text=True)
        if r.returncode != 0:
            log(f"{name}: docker run failed: {r.stderr.strip()[:300]}")
            gh.req("DELETE", f"/repos/{repo}/actions/runners/{rid}")
            return
    else:
        d = spec["dir"]
        out = open(os.path.join(STATE, name + ".out"), "w")
        # Background priority: throttled CPU and I/O, so a stuck runner cannot take over the Mac.
        p = subprocess.Popen(["/usr/sbin/taskpolicy", "-b", "/usr/bin/nice", "-n", "10", "./run.sh", "--jitconfig", cfg],
                             cwd=d, stdout=out, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)
        rec["pid"] = p.pid
    json.dump(rec, open(os.path.join(STATE, "running", name + ".json"), "w"))
    log(f"{name}: started for {repo} {labels}")


def main():
    os.makedirs(os.path.join(STATE, "running"), exist_ok=True)
    lock = os.path.join(STATE, "tick.lock")
    try:
        os.mkdir(lock)
    except FileExistsError:
        if time.time() - os.path.getmtime(lock) < 300:
            return
    try:
        conf = json.load(open(CONF))
        gh = GH()
        reap(gh)
        served = {}
        for repo, kinds in conf["repos"].items():
            served[repo] = sorted({l for s in kinds.values() for l in s["labels"]})
            try:
                jobs = queued_jobs(gh, repo)
            except Exception as e:
                log(f"{repo}: could not list jobs: {e}")
                continue
            mine = [r for r in records() if r["repo"] == repo]
            for kind, spec in kinds.items():
                ours = {l.lower() for l in spec["labels"]} | {"self-hosted"}
                want = sum(1 for j in jobs if j <= ours)
                running = [r for r in mine if r["kind"] == kind]
                waiting = [r for r in running if not r.get("was_busy")]
                if want > len(waiting) and len(running) < spec.get("max", 1):
                    try:
                        start(gh, repo, kind, spec)
                    except Exception as e:
                        log(f"{repo} {kind}: could not start a runner: {e}")
        gh.save()
        os.makedirs(os.path.dirname(HEARTBEAT), exist_ok=True)
        hb = {"version": 1, "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "repos": served}
        json.dump(hb, open(HEARTBEAT + ".tmp", "w"), indent=1)
        os.replace(HEARTBEAT + ".tmp", HEARTBEAT)
        if os.environ.get("SD_ONDEMAND_VERBOSE") == "1":
            print(f"calls={gh.calls}", file=sys.stderr)
    finally:
        os.rmdir(lock)


if __name__ == "__main__":
    main()
