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

Wants (event-driven, no minute wait): when the Stage Director dashboard starts a run it writes
~/.stagedirector/ondemand-want/<owner>~<repo>.json  {"version":1,"repo","labels":[...],"reason":"dispatch",
"at","until"} and runs `launchctl kickstart` on this job. The tick then starts a runner for each wanted
label right away (Check rules on sd-gate, and the stage's runner warming up while the gate runs), and keeps
looking every FAST_S seconds, for the wanted repos only, until the run's jobs are done or the want ends.
reason "prewarm" (a project page was opened) starts the same runners once, only for repos listed under
"prewarm" in ondemand.json, and a pre-warmed runner that gets no job is stopped after PREWARM_IDLE_S.
Runs started elsewhere (push-triggered auto deploys) still wait for the 60 s tick.

Action cache: every runner gets ACTIONS_RUNNER_ACTION_ARCHIVE_CACHE pointing at ACTION_CACHE (read-only in
containers), so "Set up job" unpacks actions from disk instead of downloading each one (Photosurgeon: 13 of its
15 s). The tick fills it: the actions runners downloaded (native runners' _diag logs) and, every 6 h, the
engine's actions by tag ("cache_actions" in ondemand.json, else CACHE_ACTIONS), as
<owner>_<repo>/<sha>.tar.gz. A missing archive is simply downloaded by the runner as before.

Token: `gh auth token` (the account gh is signed in as); never passed to a runner.
Log: ./state/ondemand.log (one line per start/stop; nothing on an empty tick).
"""
import calendar, glob, json, os, re, shutil, subprocess, sys, time, urllib.request, urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
STATE = os.path.join(HERE, "state")
CONF = os.path.join(HERE, "ondemand.json")
HEARTBEAT = os.path.expanduser(os.environ.get("SD_ONDEMAND_HEARTBEAT", "~/.stagedirector/ondemand.json"))
WANT_DIR = os.path.expanduser(os.environ.get("SD_ONDEMAND_WANT_DIR", "~/.stagedirector/ondemand-want"))
LAUNCHD_LABEL = os.environ.get("SD_ONDEMAND_LABEL", "net.webdevs.stagedirector-ondemand")
FAST_S = float(os.environ.get("SD_ONDEMAND_FAST_S", 4))       # look again this often while a dispatch want is open
FAST_MAX_S = 15 * 60                                          # one tick never stays in the fast loop longer
PREWARM_IDLE_S = int(os.environ.get("SD_ONDEMAND_PREWARM_IDLE_S", 3 * 60))
API = "https://api.github.com"
IDLE_KILL_S = int(os.environ.get("SD_ONDEMAND_IDLE_KILL_S", 8 * 60))  # started but never busy this long -> stop it
MAX_AGE_S = 4 * 3600          # hard stop for a runner, whatever it is doing
DRY = os.environ.get("SD_ONDEMAND_DRY") == "1"
ACTION_CACHE = os.path.expanduser(os.environ.get("SD_ONDEMAND_ACTION_CACHE", "~/Sites/_stagedirector-runners/cache/actions"))
CACHE_ACTIONS = ["actions/checkout@v5", "actions/upload-artifact@v4",
                 "tailscale/github-action@064b10558093f38325e838ddea35486bdc6b1d5c"]
CACHE_RESOLVE_S = 6 * 3600
CODELOAD = re.compile(r"codeload\.github\.com/([\w.-]+)/([\w.-]+)/tar\.gz/([0-9a-f]{40})")
CONTAINER_CACHE = "/home/runner/action-cache"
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
    # A native runner this process started and that has exited is a zombie until we reap it, and a zombie
    # still answers kill(0): the fast loop (minutes long) then took a finished runner for one still waiting
    # and started none for the next job, which waited for the 60 s tick.
    try:
        pid, _ = os.waitpid(rec["pid"], os.WNOHANG)
        if pid == rec["pid"]:
            return False
    except ChildProcessError:
        pass  # not our child (started by an earlier tick): kill(0) below is enough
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
        if (age > rec.get("idle_s", IDLE_KILL_S) and not rec.get("was_busy")) or age > MAX_AGE_S:
            stop(rec)
            try:
                gh.req("DELETE", f"/repos/{rec['repo']}/actions/runners/{rec['runner_id']}")
            except Exception:
                pass
            forget(rec)
            log(f"{rec['name']}: stopped ({'too old' if age > MAX_AGE_S else 'idle, no job'} after {int(age)} s)")


def start(gh, repo, kind, spec, idle_s=None, why="queued job"):
    slug = repo.split("/")[1].lower()
    name = f"od-{slug}-{kind}-{int(time.time())}"
    labels = ["self-hosted"] + spec["labels"]
    if DRY:
        log(f"DRY: would start {name} {labels} ({why})")
        return True
    jit = gh.req("POST", f"/repos/{repo}/actions/runners/generate-jitconfig",
                 {"name": name, "runner_group_id": 1, "labels": labels, "work_folder": "_work"})
    cfg, rid = jit["encoded_jit_config"], jit["runner"]["id"]
    rec = {"name": name, "repo": repo, "kind": kind, "runner_id": rid, "started": time.time(), "labels": labels,
           "idle_s": idle_s or IDLE_KILL_S, "why": why}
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
        if os.path.isdir(ACTION_CACHE):
            cmd += ["-v", f"{ACTION_CACHE}:{CONTAINER_CACHE}:ro", "-e", f"ACTIONS_RUNNER_ACTION_ARCHIVE_CACHE={CONTAINER_CACHE}"]
        cmd.append(spec.get("image", "stagedirector-runner:2.338.2"))
        r = subprocess.run(cmd, env={**os.environ, "RUNNER_JITCONFIG": cfg}, capture_output=True, text=True)
        if r.returncode != 0:
            log(f"{name}: docker run failed: {r.stderr.strip()[:300]}")
            gh.req("DELETE", f"/repos/{repo}/actions/runners/{rid}")
            return False
    else:
        d = spec["dir"]
        out = open(os.path.join(STATE, name + ".out"), "w")
        # Background priority by default: throttled CPU and I/O, so a stuck runner cannot take over the Mac.
        # "priority": "utility" (ondemand.json) is lighter throttling: set-up and checkout run ~2x faster,
        # and a runaway job is still below anything interactive.
        prio = ["-c", "utility"] if spec.get("priority") == "utility" else ["-b"]
        env = {**os.environ, **({"ACTIONS_RUNNER_ACTION_ARCHIVE_CACHE": ACTION_CACHE} if os.path.isdir(ACTION_CACHE) else {})}
        p = subprocess.Popen(["/usr/sbin/taskpolicy", *prio, "/usr/bin/nice", "-n", "10", "./run.sh", "--jitconfig", cfg],
                             cwd=d, env=env, stdout=out, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)
        rec["pid"] = p.pid
    json.dump(rec, open(os.path.join(STATE, "running", name + ".json"), "w"))
    started = True
    log(f"{name}: started for {repo} {labels} ({why})")
    return started


def serve_queued(gh, repo, kinds, jobs):
    """Start one runner per kind when a queued job wants its labels and no runner of it is waiting."""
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


def read_wants(conf):
    """Open wants for repos in our config: {repo: want}. Expired, broken or unknown ones are removed."""
    out = {}
    try:
        names = os.listdir(WANT_DIR)
    except OSError:
        return out
    now = time.time()
    prewarm = {r.lower() for r in conf.get("prewarm", [])}
    repos = {r.lower(): r for r in conf["repos"]}
    for n in names:
        if not n.endswith(".json"):
            continue
        p = os.path.join(WANT_DIR, n)
        try:
            w = json.load(open(p))
            until = calendar.timegm(time.strptime(w["until"][:19], "%Y-%m-%dT%H:%M:%S"))
            repo = repos.get(str(w["repo"]).lower())
            ok = (w.get("version") == 1 and repo and until > now and isinstance(w.get("labels"), list)
                  and w.get("reason") in ("dispatch", "prewarm") and (w["reason"] == "dispatch" or repo.lower() in prewarm))
        except Exception:
            ok = False
        if not ok:
            try:
                os.remove(p)
            except OSError:
                pass
            continue
        w["repo"], w["_file"] = repo, p
        w["labels"] = [str(l).lower() for l in w["labels"]]
        out[repo] = w
    return out


def want_state():
    try:
        return json.load(open(os.path.join(STATE, "wants.json")))
    except Exception:
        return {}


def save_want_state(st, wants):
    keep = {f"{w['repo']}@{w.get('at')}" for w in wants.values()}
    st = {k: v for k, v in st.items() if k in keep}
    json.dump(st, open(os.path.join(STATE, "wants.json.tmp"), "w"))
    os.replace(os.path.join(STATE, "wants.json.tmp"), os.path.join(STATE, "wants.json"))
    return st


def serve_wants(gh, conf, wants, st):
    """Start, once per want, a runner of each kind that carries a wanted label (unless one is already waiting)."""
    for repo, w in wants.items():
        key = f"{repo}@{w.get('at')}"
        done = set(st.get(key, []))
        mine = [r for r in records() if r["repo"] == repo]
        for kind, spec in conf["repos"][repo].items():
            if kind in done or not ({l.lower() for l in spec["labels"]} & set(w["labels"])):
                continue
            running = [r for r in mine if r["kind"] == kind]
            if any(not r.get("was_busy") for r in running):
                done.add(kind)  # one is already waiting for a job
            elif len(running) < spec.get("max", 1):
                try:
                    if start(gh, repo, kind, spec, PREWARM_IDLE_S if w["reason"] == "prewarm" else IDLE_KILL_S, f"want: {w['reason']}"):
                        done.add(kind)
                except Exception as e:
                    log(f"{repo} {kind}: could not start a wanted runner: {e}")
            # else: every runner of this kind is busy (max reached); try again on the next look
        st[key] = sorted(done)


def write_heartbeat(served):
    os.makedirs(os.path.dirname(HEARTBEAT), exist_ok=True)
    hb = {"version": 1, "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "repos": served,
          "wants": WANT_DIR, "kick": f"gui/{os.getuid()}/{LAUNCHD_LABEL}"}
    json.dump(hb, open(HEARTBEAT + ".tmp", "w"), indent=1)
    os.replace(HEARTBEAT + ".tmp", HEARTBEAT)


def fast_loop(gh, conf, served, lock):
    """While a dispatch want is open: every FAST_S s, serve wants and queued jobs of the wanted repos only."""
    t0 = time.time()
    last_hb = t0
    st = want_state()
    while time.time() - t0 < FAST_MAX_S:
        wants = {r: w for r, w in read_wants(conf).items() if w["reason"] == "dispatch"}
        if not wants:
            break
        time.sleep(FAST_S)
        os.utime(lock)  # keep the tick lock fresh, so a launchd tick does not take over
        reap(gh)
        serve_wants(gh, conf, wants, st)
        for repo, w in wants.items():
            try:
                jobs = queued_jobs(gh, repo)
            except Exception as e:
                log(f"{repo}: could not list jobs: {e}")
                continue
            serve_queued(gh, repo, conf["repos"][repo], jobs)
            # Done: every wanted runner was started, all have exited, and nothing is queued.
            alive_here = [r for r in records() if r["repo"] == repo]
            wanted_kinds = {k for k, s in conf["repos"][repo].items() if {l.lower() for l in s["labels"]} & set(w["labels"])}
            if not jobs and not alive_here and wanted_kinds <= set(st.get(f"{repo}@{w.get('at')}", [])):
                # Remove it only if it is still this want: a newer press may have replaced the file meanwhile.
                try:
                    if json.load(open(w["_file"])).get("at") == w.get("at"):
                        os.remove(w["_file"])
                except (OSError, ValueError):
                    pass
                log(f"{repo}: want done ({int(time.time() - t0)} s fast loop)")
        st = save_want_state(st, wants)
        gh.save()
        if time.time() - last_hb > 30:
            write_heartbeat(served)
            last_hb = time.time()


def cache_action(owner, repo, sha):
    """Download one action archive into the cache, as the runner expects it. True when it was missing."""
    f = os.path.join(ACTION_CACHE, f"{owner}_{repo}", f"{sha}.tar.gz")
    if os.path.exists(f):
        return False
    os.makedirs(os.path.dirname(f), exist_ok=True)
    tmp = f"{f}.{os.getpid()}.tmp"
    req = urllib.request.Request(f"https://codeload.github.com/{owner}/{repo}/tar.gz/{sha}", headers={"User-Agent": "sd-ondemand"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r, open(tmp, "wb") as o:
            shutil.copyfileobj(r, o)
        os.replace(tmp, f)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
    log(f"action cache: added {owner}/{repo}@{sha[:12]}")
    return True


def fill_action_cache(gh, conf):
    """Keep ACTION_CACHE filled. Cheap on a tick with nothing new: a stat per runner log, no network."""
    if DRY:
        return
    os.makedirs(ACTION_CACHE, exist_ok=True)
    want = set()
    seen_p = os.path.join(STATE, "action-cache-seen.stamp")
    seen_at = os.path.getmtime(seen_p) if os.path.exists(seen_p) else 0
    now = time.time()
    for kinds in conf["repos"].values():
        for spec in kinds.values():
            for f in glob.glob(os.path.join(spec.get("dir", "/nonexistent"), "_diag", "Worker_*.log")):
                if os.path.getmtime(f) >= seen_at:
                    try:
                        want |= set(CODELOAD.findall(open(f, errors="ignore").read()))
                    except OSError:
                        pass
    res_p = os.path.join(STATE, "action-cache-resolved.stamp")
    if now - (os.path.getmtime(res_p) if os.path.exists(res_p) else 0) > CACHE_RESOLVE_S:
        for ref in conf.get("cache_actions", CACHE_ACTIONS):
            name, _, tag = ref.partition("@")
            owner, _, repo = name.partition("/")
            try:
                sha = tag if re.fullmatch(r"[0-9a-f]{40}", tag) else gh.req("GET", f"/repos/{owner}/{repo}/commits/{tag}")["sha"]
                want.add((owner, repo, sha))
            except Exception as e:
                log(f"action cache: could not resolve {ref}: {e}")
        open(res_p, "w").close()
    for owner, repo, sha in sorted(want):
        try:
            cache_action(owner, repo, sha)
        except Exception as e:
            log(f"action cache: {owner}/{repo}@{sha[:12]} failed: {e}")
    open(seen_p, "w").close()
    os.utime(seen_p, (now, now))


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
        # A want (the dashboard just started a run): start its runners before the slower look at every repo.
        early = read_wants(conf)
        if early:
            st = want_state()
            serve_wants(gh, conf, early, st)
            save_want_state(st, early)
        reap(gh)
        served = {}
        for repo, kinds in conf["repos"].items():
            served[repo] = sorted({l for s in kinds.values() for l in s["labels"]})
            try:
                jobs = queued_jobs(gh, repo)
            except Exception as e:
                log(f"{repo}: could not list jobs: {e}")
                continue
            serve_queued(gh, repo, kinds, jobs)
        wants = read_wants(conf)
        if wants:
            st = want_state()
            serve_wants(gh, conf, wants, st)
            save_want_state(st, wants)
        gh.save()
        write_heartbeat(served)
        try:
            fill_action_cache(gh, conf)
        except Exception as e:
            log(f"action cache: {e}")
        fast_loop(gh, conf, served, lock)
        if os.environ.get("SD_ONDEMAND_VERBOSE") == "1":
            print(f"calls={gh.calls}", file=sys.stderr)
    finally:
        os.rmdir(lock)


if __name__ == "__main__":
    main()
