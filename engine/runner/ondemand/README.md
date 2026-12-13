# On-demand Stage Director runners (this Mac)

Owner's rule (2026-12-08): no runner process sits idle. A runner starts only when a job is waiting
for one of our labels, takes that one job, and exits.

| | |
|---|---|
| Launcher | `sd-ondemand.py`, one tick then exit, from launchd every 60 s (`net.webdevs.stagedirector-ondemand`, Background, LowPriorityIO, nice 10), and at once when the dashboard kicks it |
| Runs started from the dashboard | the dashboard writes a want (`~/.stagedirector/ondemand-want/<owner>~<repo>.json`: the run's labels, e.g. `sd-gate` + `photosurgeon-mac`) and runs `launchctl kickstart gui/<uid>/net.webdevs.stagedirector-ondemand`. The tick starts one runner per wanted label right away (the stage's runner warms up while Check rules runs), then looks every 4 s at that repo only until the run's runners have exited and nothing is queued (at most 10 min) |
| Pre-warm | opening a project page writes a `prewarm` want (at most every 3 min). Honoured only for repos listed in `"prewarm"` in `ondemand.json`; a pre-warmed runner that gets no job is stopped after 3 min (`SD_ONDEMAND_PREWARM_IDLE_S`) |
| Other runs | push-triggered auto deploys and runs started on GitHub still wait for the 60 s tick |
| Between ticks | no process at all |
| Per tick | ~0.25 s CPU; 2 list calls per repo, ETag-cached (304s, no rate-limit cost) |
| Labels | `ondemand.json` (repo → docker / native → labels) |
| Docker runner | `docker run --rm` of `stagedirector-runner:2.338.2` with a single-use JIT config; same limits as the old compose runners (3 GB, 2 CPUs, 512 pids, caps dropped, no-new-privileges, no Docker socket) |
| Native runner | `native/<repo>/run.sh --jitconfig …` under `taskpolicy -b` + `nice 10` (Xcode, codesign, keychain). Background policy also throttles network: it takes ~40 s to come online and builds run slower |
| Never got a job | stopped and deleted from GitHub after 8 min (`IDLE_KILL_S`); any runner after 4 h |
| Heartbeat | `~/.stagedirector/ondemand.json` (labels served + `updatedAt`, plus `wants` dir and `kick` target: the dashboard writes wants only when these are there) for the Stage Director dashboard |
| Log | `state/ondemand.log` (start / exit / stop lines only) |
| Token | `gh auth token` (the account gh is signed in as); never given to a runner |

Source of truth: this folder in the Stage Director repo (`engine/runner/ondemand/`). Installed copy on the owner's
Mac: `~/Sites/_stagedirector-runners/ondemand/` (with its own `ondemand.json`, not in git). Install: copy
`sd-ondemand.py` there; launchd picks it up on the next tick.

`ondemand.json` shape: `{"repos": {"owner/repo": {"docker": {"labels": ["sd-gate"], "max": 1}, "native": {"labels":
["x-mac"], "dir": "/abs/runner/dir", "max": 1}}}, "prewarm": ["owner/repo"]}` (keys starting with `_` are comments).

Try a tick without starting anything: `SD_ONDEMAND_DRY=1 SD_ONDEMAND_VERBOSE=1 /usr/bin/python3 sd-ondemand.py`

Turn on:  `cp net.webdevs.stagedirector-ondemand.plist ~/Library/LaunchAgents/ && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/net.webdevs.stagedirector-ondemand.plist`
Turn off: `launchctl bootout gui/$(id -u)/net.webdevs.stagedirector-ondemand`

## Action cache

Each runner gets `ACTIONS_RUNNER_ACTION_ARCHIVE_CACHE` (containers: the folder mounted read-only at
`/home/runner/action-cache`), pointing at `~/Sites/_stagedirector-runners/cache/actions`
(`SD_ONDEMAND_ACTION_CACHE`). "Set up job" then unpacks `actions/checkout`, `upload-artifact` and the
Tailscale action from disk instead of downloading them each job. The tick fills the folder from the native
runners' logs and, every 6 h, from `cache_actions` in ondemand.json (default: the engine's actions). A
missing archive is downloaded by the runner as before. Photosurgeon: action download 13 s -> 6 s.

## Pre-warm

`"prewarm": ["owner/repo", ...]` in ondemand.json: opening that project's page in the dashboard starts its
gate and stage runners (stopped after 3 min unused), so a press finds them online. Photosurgeon: Check rules
started 5 s after the press instead of 10-75 s.

## Priority

Native runners run at background priority (`taskpolicy -b`): disk and CPU are throttled hard, so a stuck job
cannot slow the Mac, but "Set up job" takes ~10 s. `"priority": "utility"` on a native spec uses
`taskpolicy -c utility` instead: lighter throttling, still below anything interactive.
