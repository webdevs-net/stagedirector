# On-demand Stage Director runners (this Mac)

Owner's rule (2026-12-08): no runner process sits idle. A runner starts only when a job is waiting
for one of our labels, takes that one job, and exits.

| | |
|---|---|
| Launcher | `sd-ondemand.py`, one tick then exit, from launchd every 60 s (`net.webdevs.stagedirector-ondemand`, Background, LowPriorityIO, nice 10) |
| Between ticks | no process at all |
| Per tick | ~0.25 s CPU; 2 list calls per repo, ETag-cached (304s, no rate-limit cost) |
| Labels | `ondemand.json` (repo → docker / native → labels) |
| Docker runner | `docker run --rm` of `stagedirector-runner:2.338.2` with a single-use JIT config; same limits as the old compose runners (3 GB, 2 CPUs, 512 pids, caps dropped, no-new-privileges, no Docker socket) |
| Native runner | `native/<repo>/run.sh --jitconfig …` under `taskpolicy -b` + `nice 10` (Xcode, codesign, keychain). Background policy also throttles network: it takes ~40 s to come online and builds run slower |
| Never got a job | stopped and deleted from GitHub after 8 min (`IDLE_KILL_S`); any runner after 4 h |
| Heartbeat | `~/.stagedirector/ondemand.json` (labels served + `updatedAt`) for the Stage Director dashboard |
| Log | `state/ondemand.log` (start / exit / stop lines only) |
| Token | `gh auth token` (the account gh is signed in as); never given to a runner |

Try a tick without starting anything: `SD_ONDEMAND_DRY=1 SD_ONDEMAND_VERBOSE=1 /usr/bin/python3 sd-ondemand.py`

Turn on:  `cp net.webdevs.stagedirector-ondemand.plist ~/Library/LaunchAgents/ && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/net.webdevs.stagedirector-ondemand.plist`
Turn off: `launchctl bootout gui/$(id -u)/net.webdevs.stagedirector-ondemand`
