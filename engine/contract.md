# Deploy-command contract

Every project that Stage Director drives implements the commands named in its
`stagedirector.yml` (`deploy`, `rollback`, `status`, `tools.*`). The workflow in
`.github/workflows/stagedirector.yml` in the Stage Director repo (each project calls it from the
short file `engine/workflow/stagedirector.yml`) runs them on the self-hosted runner, from a clean
checkout of the commit being moved, with the host SSH key loaded in `ssh-agent`.

The dashboard never runs these commands and never talks to a host. It starts a
`workflow_dispatch` run and reads results from the GitHub API. One exception, local mode only:
`tools.contentDiff` (read-only, run by a dashboard at `localhost` from the programmer's own checkout).

## Environment the commands get

| Variable | Meaning |
|---|---|
| `STAGEDIRECTOR=1` | running under Stage Director |
| `GITHUB_ACTIONS=true` | set by Actions |
| `STAGEDIRECTOR_STAGE` | stage id, e.g. `live` |
| `STAGEDIRECTOR_COMMIT` | full SHA; equals `git rev-parse HEAD` |
| `STAGEDIRECTOR_ACTOR` | GitHub login that started the run |
| `STAGEDIRECTOR_REQUESTED_BY` | who asked, as sent by the dashboard (`auto` for pushes) |
| `STAGEDIRECTOR_RUN_URL` | link to the run, for logs and records |
| `STAGEDIRECTOR_APPROVAL` | path to the approval file; only for `deploy`/`rollback` into a `pushers: code-owners` stage |
| `STAGEDIRECTOR_NO_DOWNTIME` | `1` when `noDowntime: true` in `stagedirector.yml`, else `0` (see [No-downtime switch](#no-downtime-switch-nodowntime-true)) |
| `SSH_AUTH_SOCK` | agent holding the host key from the environment secret |

There is no terminal (stdin is not a TTY). A command must never wait for input.

`GH_TOKEN` is the run's own token (`contents: write`, `deployments: write`, `actions: read`). An app
project whose deploy starts its own release workflow sets `actions: write` in its own short workflow file
(one line, marked there); websites keep `read`. With that, a deploy command may start the project's
own workflow and follow it
(`gh workflow run release.yml …` then `gh run watch <id> --exit-status`). A run started with this token
is attributed to `github-actions[bot]`, so the started workflow must not trust its actor: check the
approval record itself if it releases anything (Example App's `release-check.sh` does).

Placeholders in `stagedirector.yml` commands: `{backup}`, `{commit}`, `{stage}`.

## Where the job runs

Local first: every job runs on the owner's own self-hosted runners unless the project opts in to
GitHub's machines.

`runner: <label>` in `stagedirector.yml` = self-hosted runner with that label (the normal path).
`runner: github` = opt in to GitHub-hosted `ubuntu-latest`; if the environment has
`TS_OAUTH_CLIENT_ID`/`TS_OAUTH_SECRET` the job joins the tailnet first, and the variable
`STAGEDIRECTOR_KNOWN_HOSTS` pins host keys. Used with `kits/ssh-compose` (forced-command SSH).
The rules check runs on a runner labelled `sd-gate` unless `gateRunner: github` (GitHub-hosted).
Left out means self-hosted. The dashboard always sends `gate_runner`; a workflow copied before that
input existed is started without it (and its own old default applies until the project copies the new one).

`host: none` in `stagedirector.yml`: the commands reach no host (an app published as a GitHub
Release, a package registry). The workflow then skips Tailscale, known hosts and the SSH key, so the
stage's environment needs no host secrets.

`timeoutMinutes` (5–360, default 45): how long the deploy job may run. A deploy that starts another
workflow and follows it needs room for that workflow's whole run. If the Stage Director job is
cancelled or times out, the workflow it started keeps running: check it before pressing again.

`type: app`: dashboard wording only ("Release to users", "Download the beta"); the website-only
tools are hidden. The dashboard shows the `v*` tag on each stage's commit.

## Exit codes

| Code | Meaning | Workflow does |
|---|---|---|
| `0` | done | runs the stage's smoke test, then `tools.clearCache` |
| `2` | refused before touching the host (a rule failed, bad input, unreachable host) | marks the deployment `failure`; no rollback |
| anything else | failed, the host may be changed | Safety net: runs `rollback` with the backup id if one was printed, marks the deployment `failure` (rolled back) or `error` (could not roll back) |

## Work only on the stage (Overwrite OK)

Before replacing files on a stage, a deploy command should check for work
that exists only there and is not in `STAGEDIRECTOR_COMMIT`: files edited on the server by hand, or a
commit from another branch that was put on the stage. If it finds any, it refuses (exit `2`, nothing
changed) and prints:

```
STAGEDIRECTOR_REFUSED=unsaved-work
STAGEDIRECTOR_UNSAVED=<path>      # one per file edited on the server
STAGEDIRECTOR_UNMERGED=<path>     # one per file from a commit this one does not include
```

The workflow turns that into a failure annotation titled "Stage has work not in git"; the dashboard
shows an amber banner listing the files with an **Overwrite anyway** button. That button (a person
only, never a Claude session) writes `refs/stagedirector/overwrite/<stage>` at the commit and starts
the deploy again. The workflow deletes that ref as it reads it (it counts once), honours it only for
that exact commit, and then runs the deploy command with
`STAGEDIRECTOR_OVERWRITE=1`. The command goes ahead and backs up what it replaces as usual. On the last stage (live) the
button shows only to code owners, and the deploy still needs the code owner's approval of that commit.
Example: `scripts/deploy.sh` in example-org/example-site.

## Backup id

`deploy` prints one line, exactly:

```
STAGEDIRECTOR_BACKUP=<id>
```

as soon as the backup exists, before anything that can fail afterwards (swap,
smoke test). `<id>` matches `[A-Za-z0-9._:-]+`. The workflow stores it in the
GitHub Deployment status (`backup=<id>`) and passes it to `rollback` as `{backup}`.
A deploy that changed nothing may omit it.

`rollback <stage> <id>` restores the host to how it was before that deploy, runs
without input, and exits `0` only when it did.

## Smoke test

After exit `0` the workflow fetches `url` + each `smokeTest` path. Only 2xx passes.
A password-protected stage (for example staging behind HTTP Basic auth) needs the
repo or environment secret `STAGEDIRECTOR_BASIC_AUTH` (`user:password`) so the smoke
test can sign in and really check the pages. A 401 always fails: a page the test
could not open was not checked. Anything else fails too and triggers the Safety net. A project's own
script may also smoke-test (and exit `1`), which is fine.

## `status --json`

Prints a JSON array of `StageStatus` (see `src/lib/types.ts`), one per deployable
stage, and nothing else on stdout:

```json
[
  {"stageId": "staging", "commit": "9f2c…", "deployedAt": "2026-11-18T10:02:00Z",
   "deployedBy": "alex", "behindBy": 0, "outOfSync": [], "pinned": false},
  {"stageId": "live", "commit": "41ab…", "deployedAt": "2026-11-10T09:00:00Z",
   "deployedBy": "alex", "behindBy": 3, "outOfSync": [], "pinned": false}
]
```

- `commit` is what the **host** says is there (after rollbacks), `null` if unknown.
- `behindBy` = commits on the previous stage that this stage lacks (0 if unknown).
- `outOfSync` may be `[]`; the full list comes from `tools.syncCheck`.
- `pinned` is always `false` here. Pins live in GitHub (below); the data layer overrides it.

The data layer may treat GitHub Deployments as the main source and use
`status --json` to spot hosts changed outside Stage Director.

## `tools.syncCheck` (drift)

Prints one changed path per line (files git put on the host that now differ or are
missing there). Empty output = in sync. Exit `0` either way; `2` if it cannot tell.

## `tools.snapshot` (Save a backup)

A full backup of one stage as it is now, started by the dashboard's **Save a backup**
(`action: snapshot`). `{stage}` is filled in. Same who-may rules as a deploy into that stage
(code owners for live), but no approval and allowed while pinned, because it changes nothing
on the site. Exit `0` only when the backup is stored off the host; print one line
`STAGEDIRECTOR_SNAPSHOT=<id>` naming it. Example (WordPress with UpdraftPlus to Backblaze):
`scripts/deploy.sh backup {stage}` running `wp updraftplus backup --send-to-cloud`.

## `tools.copyLiveToStaging` (Copy live to staging)

Brings live's content (new posts, users, media) into the staging stage, started by the toolbox's
**Copy live to staging** (`action: copy-live`). The dashboard sends it to the stage just before the last one.
The workflow refuses it on the first or last stage, on a stage whose `pushers` is not `developers`, on a
pinned stage, and when the command is missing. Same who-may rule as a deploy to that stage; no approval.

The command must:
- **never write to live** (read it only);
- keep work that exists only on staging, or refuse and list the conflicts;
- back up the stage first and print `STAGEDIRECTOR_BACKUP=<id>`;
- exit `0` only when nothing that was on staging was lost, `2` if it refused before changing anything,
  anything else if it failed or found a loss (the backup id is shown; there is no automatic rollback).

After exit `0` the workflow clears the cache and runs the stage's smoke test. Example (WordPress, a merge that
never replaces staging's database): Example Site `scripts/copy-live-to-staging.sh --apply --uploads`.

## `tools.pushContent` (Push content to live)

Moves content from the stage before live to the last stage, in two runs started from the toolbox's **Push
content to live** page. Both run on the last stage only, which must be `pushers: code-owners`.

"Content" is whatever rows the site's scripts define: `<type>` below is free text that the dashboard only shows,
groups and counts by (it never decides anything from it). A WordPress site moves pages and posts (types `page`,
`post`). Photosurgeon also moves its photo data: types `attachment` (a photo's caption and tags), `gallery`, `menu`
and `image-files` (one row, id `0`, for metadata written into the image files). The Overview card counts rows by
type ("2,747 photos, 43 galleries, 1 menu, 1 image-files changed"; `attachment` is shown as photos, a type it does
not know as written), and the review page groups each kind's rows by type, with a tick box for each group.
Ids are strings: `0` is a valid id.

Apply time counts against the stage's `timeoutMinutes`, like a deploy: an apply that writes thousands of rows (or
rewrites image files) must fit in it, or the run is stopped part-way. Raise `timeoutMinutes` or apply in parts.

**Labels (optional, display only).** A project can say what its push really does, so the run window and the
Push content page stop using the general wording. The workflow ignores these keys; only the dashboard reads them.

```yaml
tools:
  pushContent:
    preview: scripts/content-push.sh preview
    apply: scripts/content-push.sh apply
    description: Moves photo details, gallery text and the main menu. Never contact forms, users or settings.
    previewSteps:
      - Reading photo details and gallery text on staging
      - Comparing with live (nothing changes)
    applySteps:
      - Checking the export is the one previewed
      - Backing up live's database
      - Writing photo details and gallery text
      - Making sure the site still loads
```

- `description`: one line (at most 300 characters) shown on the Push content page as "What this site pushes".
- `previewSteps`, `applySteps`: the steps of a preview and an apply run, in order (1 to 12 labels, each at most 120
  characters). The run window shows them as the run's list, and the current one in its headline.
- Without them the dashboard says "content": preview "Exporting staging's content", "Dry run on live (nothing
  changes)"; apply "Checking the export is the one previewed", "Backing up rows on live", "Writing content to
  live", "Making sure the site still loads".
- The dashboard sees only the workflow's phases, never what the command is doing inside. With a project's own
  labels it shows the **first** label while the run is checking and getting ready (the gate), the **second** while
  the command runs, the **last** while the workflow finishes, and ticks them all when the run passes. So put the
  check the gate makes first, and the step that takes longest second, if it matters which one shows.
- Older dashboards refuse a `stagedirector.yml` with these keys (unknown key): update the dashboard first.

**Step reports (optional, display only).** A command can say which of its own labels it is on, so the run window
stops guessing from the workflow's phases. While it runs, it writes (replacing the file each time)
`$STAGEDIRECTOR_PROGRESS_FILE` if set, else `~/.stagedirector/progress/$GITHUB_RUN_ID.json`, on the runner:

```json
{"step": 5, "label": "Writing copyright into image files", "detail": "4,210 of 14,615", "at": "2026-12-13T06:40:00Z"}
```

- `step`: 1-based into `previewSteps` / `applySteps` (the run's own list). The window ticks the steps before it and
  shows it as current, with `detail` in brackets (at most 120 characters). It may also print
  `STAGEDIRECTOR_STEP=<n> <label> (<detail>)` in its log for people reading the log; the dashboard reads the file.
- A dashboard on the same machine reads `~/.stagedirector/progress/<run id>.json` (or
  `STAGEDIRECTOR_STEP_PROGRESS_DIR/<run id>.json`) while a content preview or apply is in progress. No file, a
  broken one, a step out of range, or an `at` over 30 minutes old: the window falls back to the phases as above.
- Only useful with a runner on the dashboard's machine and the same home folder (a native runner, not a container).

**Preview** (`action: content-preview`, `tools.pushContent.preview`). Exports the stage before live and
dry-runs the import on this stage. It must change nothing on this stage. It must print, each on its own line:

- `STAGEDIRECTOR_CONTENT_EXPORT=<path>` (the export file on the host; letters, digits and `._~/@+-` only)
- `STAGEDIRECTOR_CONTENT_SHA=<sha256 of that file, 64 lowercase hex>`
- `STAGEDIRECTOR_CONTENT_ITEM=<kind>\t<id>\t<type>\t<title>[\t<reason>]` per row, kind one of `update`, `create`,
  `unpublish` (applying it takes the page off public view on live; a normal, tickable row, unticked by default),
  `newer-here` (skipped: changed on live after staging), `mismatch` (the id on live is another kind of content,
  e.g. a form entry; never written; `<reason>` is shown beside it in plain words), `only-here`, `missing-upload`.
  `type-clash` is the old name of `mismatch` (same id, other kind of content on live) and is read as that: never tickable.
- When there is nothing new on the stage before live since the last push: print
  `STAGEDIRECTOR_CONTENT_EMPTY=<since>` (an ISO time is shown in the viewer's own time zone; any other text is shown
  as is) and **no** export or sha lines, then exit `0`. That is a good preview with nothing to apply, not a failure.

Exit `0` when the dry run finished. The workflow posts a `Content preview` annotation
(`export=<path> sha=<sha> <kind>=<n> …`) that a later apply's gate reads, and the dashboard lists the items.

**Apply** (`action: content-apply`, `tools.pushContent.apply`, workflow input `preview_run`). Only a code owner,
as a person (never `claude:*`, never a bot), on a stage that is not pinned. The gate refuses unless `preview_run`
is a content-preview run of this workflow, for this stage and commit, that passed, started under 24 hours ago, with
no newer preview and no apply since. It passes `STAGEDIRECTOR_CONTENT_EXPORT`, `STAGEDIRECTOR_CONTENT_SHA` and
`STAGEDIRECTOR_PREVIEW_RUN` to the command, which must:

- refuse (exit `2`, nothing written) unless the file's sha256 equals `STAGEDIRECTOR_CONTENT_SHA`;
- back up every row it touches first and print `STAGEDIRECTOR_BACKUP=<path>`;
- print `STAGEDIRECTOR_CONTENT_COUNTS=<kind>=<n> …`;
- exit `0` on success, anything else on failure (the backup path is shown; there is no automatic restore).

**Choosing rows.** On the Push content page every `update`, `create` and `unpublish` row has a tick (updates and
creates start ticked, `unpublish` rows unticked; a `mismatch` row has none). The dashboard sends the ticked ids as workflow input `content_ids`
(comma-separated), and the gate hands them to the command as:

- `STAGEDIRECTOR_CONTENT_IDS=<id,id,…>`: write only these rows. **Empty or unset = every `update` and `create`
  row, no type clash**, exactly as before selection existed (the dashboard sends it empty when the ticks equal that
  default, so older commands keep working).
- `STAGEDIRECTOR_CONTENT_CLASH_IDS=<id,id,…>`: the ticked ids that are `unpublish` rows. Such a row is written
  only when its id is in this list: ticking it is the opt-in. Unset or empty = write none.
- `STAGEDIRECTOR_CONTENT_PARTIAL=1` when `STAGEDIRECTOR_CONTENT_IDS` is set (a selection). A partial apply must NOT
  move the "last push" marker past rows it did not write: the unticked and skipped rows stay on the next preview
  until they are pushed or dismissed. Unset/empty = a full apply, which may move the marker as before.

The preview's `Content preview` annotation carries `ids=<every update, create and unpublish id>` and
`clash=<the unpublish ids>`. A preview with nothing to apply carries `empty=<since>` instead of `export=`/`sha=`, and the gate refuses to apply it. The gate refuses (nothing written) when `content_ids` is not a list of ids
(`[A-Za-z0-9_-]`, at most 40 characters each, at most 5000) or any id is not in the preview's `ids=`; a preview made
before `ids=` existed cannot be used with a selection (run a new preview). The command should still skip an id it
does not find in the export. A workflow file that predates `content_ids` makes the dashboard refuse to start an
apply with ticks, rather than apply everything.

The run records preview run, export, sha, backup, counts, approved by (the code owner who pressed Apply) and
requested by in its summary and a `Content applied` annotation. After `0` the workflow clears the cache and runs
the smoke test. Example (WordPress): Example Site `scripts/content-push.sh preview|apply`, wrapping
`scripts/content-export.php` (on staging) and `scripts/content-import.php --from=FILE [--apply]` (on live).

## `tools.contentDiff` (What differs now, optional)

An instant "what differs now" on the Push content page, with no GitHub run: the dashboard runs these two commands
itself, from the project's checkout on the programmer's own machine. Only a dashboard opened at `localhost`, with
the repo's path in `stagedirector.local.json` (or `STAGEDIRECTOR_LOCAL_PATHS`), runs them; the shared dashboard and
the workflow ignore the key.

```yaml
tools:
  contentDiff:
    fetch: scripts/content-diff.sh fetch           # copy small fingerprint files of both stages to this computer
    compare: scripts/content-diff.sh compare --json  # compare those local copies; milliseconds, no network
```

- Each command is split on spaces and run without a shell. The first word must be a path inside the project (no
  leading `/`, no `..`). The scripts are the ones committed on the project's `branch` on origin, not the
  checkout's working files: the dashboard fetches `origin/<branch>` in the checkout and extracts the folders the
  two commands start from into `~/.stagedirector/tools/<owner>~<repo>/` (again when that commit changes), and runs
  them there. So it works whatever branch or unsaved work the checkout has open, and never touches its files.
- Both must be **read-only** on every stage.
- `fetch` runs in the background when a project page is opened (at most one at a time per project), and again when
  the page gets focus and the last copy is over 60 s old (or the last fetch failed, after 60 s). Timeout 90 s; on
  failure its last stderr line is shown (a leading `ERROR:` is dropped).
- `compare` runs after each finished fetch (and once at start on whatever copies are already there). Timeout 10 s.
  Its last stdout line must be JSON:

```json
{"rows": {"<id>": "<type>"}, "titles": {"<id>": "<title>"},
 "counts": {"photos": 12, "galleries": 1, "image-files": 40, "total": 14},
 "files_need": 40, "staging_updated": "2026-12-12T21:04:00Z", "live_updated": "2026-12-12T20:58:13Z"}
```

  `rows`: every row the stage before live has that live lacks or has differently (ids as in Push content,
  `[A-Za-z0-9_-]`, at most 40 characters; `<type>` free text, `attachment` shown as photos). `files_need`: files on
  live that still need work (Photosurgeon: image files without the copyright). `*_updated`: when each side's
  fingerprints last changed (ISO time, shown in the viewer's zone). `counts` is the script's own count (optional).
  `titles` (optional): what a person calls each differing row, as staging has it ("Newest Gallery", for a photo
  "Women's Quarter (WomensQuarter.jpg)"); one line, at most 200 characters; ids not in `rows` are ignored.
- The page shows the counts by type, the differing rows per type (folded) by title with the id as a small detail,
  and `files_need`. A row without a title in `titles` takes its title from the latest preview, else shows its id. Display only: Preview
  and Apply still run as workflow runs, and Apply still writes exactly what a passed preview showed.
- Older dashboards refuse a `stagedirector.yml` with this key (unknown key): update the dashboard first.

Example: Photosurgeon `scripts/content-diff.sh` (fingerprint files kept current by a must-use plugin's save hooks).

## `tools.preflight` (Check before going live)

A read-only answer to "would Put live work right now?", started by the toolbox's **Check before going live**
(`action: preflight`) on the last stage. The workflow refuses it on any other stage and when the command is
missing. It runs while the stage is pinned. A code owner starts it; a Claude session may ask.
It checks the commit on the stage before the last one: what Put live would send.

**It also runs by itself.** When an update waits on the stage before the last one and that commit has no check
newer than its deploy (or the check is over a day old), the dashboard starts one and shows the result beside Put
live. It starts as the signed-in code owner, so it needs the dashboard open in a code owner's browser: when a run
ends, or when the project page opens. It never starts while another run is going or waiting, never repeats a check
that failed or was stopped until the next update, and never puts anything live. Put live still runs its own check.

The command must:
- **change nothing** on any stage (read only, dry runs only);
- print one line per check: `STAGEDIRECTOR_PREFLIGHT=<check>\t<ok|warn|fail>\t<detail>`;
- exit `0` when nothing failed (warnings allowed), anything else when Put live would not go through.

The workflow puts the checks in a table in the run summary. Useful checks: the previous stage holds exactly the
default branch; that commit was deployed there; the last stage has no server edits; plugins and settings match
between the stages; a recent backup exists. Example: Example Site `scripts/preflight.sh`.

## Put live with the go-live check and with content

Two additions to a deploy on the **last** stage, so a go-live is one run:

- **Go-live check first.** When the project has `tools.preflight`, Put live runs it before anything changes. Exit
  `0` continues. Anything else stops the run, exit `1`, nothing changed, with the annotation
  `::error title=Go-live check failed::Go-live check failed for <stage>, so nothing was put live. Failed: a, b`
  (the dashboard reads it, `src/lib/goLiveCheck.ts`). A code owner can press **Put live anyway**: the same one-shot
  OK as Overwrite anyway, for that commit. It also lets the deploy replace server edits.
- **Put live with this content** (`tools.pushContent`). The dashboard sends `preview_run` with the deploy. The gate
  checks that preview like an Apply (a passed content preview of this stage at this exact commit, the newest, at
  most a day old, not applied since, by a code owner in person, never a Claude session). After the code deploys and
  its smoke test passes, the same run applies that export (`tools.pushContent.apply`, same contract as
  `content-apply`). **The code stays live whatever happens to the content:** a refused or failed apply ends the run
  as failed with the backup path in the summary, and nothing rolls the code back.

**Only what there is to do.** A step with nothing to do is skipped and the summary says so: the code step when the
stage already has the commit (the deploy command prints "Nothing to deploy"; the cache is not cleared); the content
step when the preview would change no pages or posts (`update=0 create=0` in its annotation; no backup, no write);
data steps run once per site, so only new ones run. The dashboard disables **Put live with this content** for a
preview that changes nothing.

Order of one run: go-live check, backup and code, settings and data steps (the deploy command), smoke test, content
apply, cache clear, smoke test.

## `tools.clearCache`

Clears the stage's caches (`STAGEDIRECTOR_STAGE`). Idempotent. Failure is reported
but does not fail a deploy.

## No-downtime switch (`noDowntime: true`)

Optional. With `noDowntime: true` in `stagedirector.yml` the workflow sets
`STAGEDIRECTOR_NO_DOWNTIME=1`, and a deploy command that supports it works with
**release folders and one atomic switch** instead of copying over the running site:

```
<base>/releases/<release id>/   one complete copy per release (id = commit sha or timestamp)
<base>/current -> releases/<id> the site serves from this symlink
```

1. **Prepare** the new release in its own folder while the old one keeps serving:
   copy or check out the files, install dependencies, build images. Nothing visible changes.
2. Print `STAGEDIRECTOR_BACKUP=<id of the release now in current>`. The backup *is* the
   previous release folder; no copy is needed.
3. **Switch** in one step: `ln -sfn releases/<new> current.tmp && mv -T current.tmp current`
   (a rename is atomic, so a request sees either the old or the new release, never a mix).
   Then reload what needs it (PHP-FPM/OPcache reload, `docker compose up -d` without a build).
4. Smoke test as usual. On failure the Safety net calls `rollback <stage> <backup>`.

`rollback <stage> <id>` with no-downtime = point `current` back at `releases/<id>` (same
atomic rename) and reload. This is the **instant undo**: seconds, no copying, no rebuild.

Rules:
- Shared data never lives in a release folder: uploads, `.env`, caches, databases are
  outside and linked in (e.g. `releases/<id>/wp-content/uploads -> ../../shared/uploads`).
- Keep at least the current and the previous release (the kit keeps 5). Never delete the
  folder `current` points to or the newest backup id.
- A host that can't do it (no symlinks, a web root that must be a real folder) ignores the
  flag and deploys the normal way. The deploy should print one line saying so.
- Database migrations are not undone by the switch. A change that needs one should either
  be backwards compatible or not use the instant undo.

The SSH-compose kit (`engine/kits/ssh-compose`) supports this with `NO_DOWNTIME=true` in its
host `.env`: each release is a `git worktree` under `RELEASES_DIR`, images are built
before the switch, and `up -d` then only swaps containers (a few seconds per changed
container, not the whole build). Undo needs no rebuild.

## Approval file (non-interactive live)

For `deploy` and `rollback` into a `pushers: code-owners` stage the workflow writes
a JSON file (mode 600, deleted at the end of the job) and sets
`STAGEDIRECTOR_APPROVAL` to its path:

```json
{
  "version": 1,
  "repo": "owner/name",
  "stageId": "live",
  "commit": "<full sha>",
  "action": "deploy",
  "by": "<code owner who approved; for rollback, the code owner who pressed Undo>",
  "at": "<ISO time of the approval>",
  "actor": "<github.actor>",
  "requestedBy": "<requested_by input>",
  "runUrl": "https://github.com/…/actions/runs/…",
  "expiresAt": "<now + timeoutMinutes + 15 min, ISO UTC>"
}
```

A deploy script that normally insists on a terminal for live may skip the prompt
**only** when all hold, and must refuse otherwise:

- `GITHUB_ACTIONS=true` and the file exists;
- `version == 1`, `stageId` is its live stage, `action` matches what it is doing
  (a `deploy` approval also allows `rollback`, so the Safety net can undo that deploy);
- for `deploy`, `commit` equals `git rev-parse HEAD`;
- `by` is non-empty, does not start with `claude:`, does not end in `[bot]`;
- `requestedBy` does not start with `claude:`;
- `expiresAt` is in the future.

The file is a hand-over, not the lock: anyone with a shell on the runner could write
one. The real locks are the workflow's checks plus the GitHub Environment holding
the host key (next section). Keep every safety check the script already has
(branch rule, staged-first, lint, backups). Anything that normally asks a person to
confirm something unusual (e.g. overwriting edits made on the server) should refuse
(exit `2`) without a terminal.

## Live gate (what the workflow checks)

In order; the first failure stops the run with a plain-English reason in the run
summary. All policy is read from `stagedirector.yml` and `CODEOWNERS` on the
**default branch**, never from the commit being moved.

1. **Dispatch from the default branch.** A run started on another ref is refused.
2. **Inputs valid.** Stage id in config, 40-char SHA present in the repo, action one of
   `deploy|rollback|pin|unpin|clear-cache`.
3. **Who.**
   - `pushers: none` → always refused.
   - `developers` → `github.actor` has write/maintain/admin.
   - `code-owners` → only `workflow_dispatch` (never on push); `github.actor` **and**
     `github.triggering_actor` are listed on the `*` line of CODEOWNERS (teams
     expanded), are not bots; `requested_by` does not start with `claude:`.
     So the dashboard must start live runs with the **person's own** GitHub token.
4. **Pinned.** `refs/stagedirector/pins/<stage>` exists → deploy/rollback refused.
   `pin` creates/moves that ref to the commit; `unpin` deletes it. Same "who" rules.
5. **Approval of this exact commit** (deploy into code-owners stage). The newest commit
   status with context `stagedirector/approval/<stage>` on the commit must be
   `success`, its `creator` (recorded by GitHub, cannot be faked by the caller) must be a
   code owner and a person, and its description must not start with `claude:`. A later
   status with another state (e.g. `error`, "approval withdrawn") cancels it.
   The dashboard records an approval by calling
   `POST /repos/{o}/{r}/statuses/{sha}` **with the code owner's own token**:
   `{"state":"success","context":"stagedirector/approval/live","description":"Approved by <login>"}`.
   The workflow token cannot pass: its creator is `github-actions[bot]`.
6. **Strict order** (deploy). The nearest earlier stage with a `deploy` command must be
   on this commit: its newest GitHub Deployment whose newest status is `success` has
   `sha == commit`.
7. **Environment lock.** The run job uses GitHub Environment `stagedirector-<stage>`.
   The host SSH key is a secret of that environment only. Configure:
   - Deployment branches: **default branch only** (so an edited workflow file
     on a branch never gets the key).
   - For live: **Required reviewers** = the code owners, and *Prevent self-review* off
     if the approver is also the one pressing the button. The dashboard can submit
     that review for the person (`POST …/actions/runs/{id}/pending_deployments` with
     their token), so it stays one press.
   Plan check (2026-11-18): example-org is a personal account on **GitHub Pro**. Per
   GitHub's docs, Pro gives private repos environments, environment secrets and
   deployment-branch rules, but **not required reviewers** (Enterprise only for private
   repos). Not tested by creating one. So for Example Stack and Example Site the live lock is
   step 5 (code-owner approval record) + environment secrets limited to `main`.
   Separate keys per stage keep the live key out of staging jobs.
8. Branch protection on the default branch, with CODEOWNERS review required for
   `CODEOWNERS`, `stagedirector.yml` and `.github/workflows/`, is what makes 1–7 hold.
   Set it up.

### Known limit: tools signed in as a code owner

The approval check trusts GitHub's record of **who created** the commit status. It cannot tell a
person pressing Approve from any program using that person's GitHub sign-in: `gh` on their computer,
a script, or an AI session running `gh` as them. Such a tool can create
`stagedirector/approval/<stage>` itself and then start the run, and every check passes. The
`claude:` description check only stops sessions that say who they are.

What closes it (the owner chooses):
- **Separate sign-in for agents**: AI sessions and scripts use a fine-grained token (or a separate
  account) **without** "Commit statuses: write" and "Actions: write" on project repos. Then only the
  person, through the dashboard, can approve or start a run.
- **A local guard**: a Claude Code `PreToolUse` hook that refuses commands which create an approval
  status, start a live release or run a live deploy (Example App has one as a proposal:
  `docs/proposals/stagedirector-approval-guard.py`). Cheap, but only covers Claude Code's shell.
- **Required reviewers** on `stagedirector-live`: not available for private repos below Enterprise,
  and a review can also be submitted through the API with the same sign-in, so not enough alone.

## Records the dashboard reads

- **GitHub Deployments** (`environment` = stage id): one per deploy, `ref` = commit,
  `payload` = `{requestedBy, approvedBy, runUrl}`. Statuses: `in_progress` →
  `success` (description has `backup=<id>`) | `failure` (refused, or failed and rolled
  back) | `error` (failed and NOT rolled back: check the site) | `inactive` (undone by a
  later rollback). `auto_inactive` is off, so **"what is on a stage" = the newest
  deployment whose newest status is `success`.**
- **Commit statuses** `stagedirector/approval/<stage>`: approvals.
- **Refs** `refs/stagedirector/pins/<stage>`: pins.
- **Workflow runs** (name "Stage Director"): busy state, logs, history. A run's
  summary says who, what and why it was refused.
- GitHub keeps only one *pending* run per concurrency group (per repo). A third press
  while one runs and one waits replaces the waiting one; the UI should show "busy".

## Limits in this version

- A push deploys only the **first** `trigger: auto` stage.
- Live takes what Example Site's script allows (only `origin/main` tip). If `main`
  moves after approval, approve the new tip.
- Custom refs for pins: if GitHub refuses `refs/stagedirector/...` for a repo, switch
  to tags `stagedirector-pin-<stage>` (two lines in the workflow).

## Outside deploys

Sometimes a stage is deployed without Stage Director (e.g. `scripts/deploy.sh staging`
from a terminal). So the dashboard still shows what each stage really runs:

1. **Version marker.** Every deploy (inside or outside Stage Director) writes the full
   commit SHA to `.stagedirector-version` in the site's web root, e.g.
   `git rev-parse HEAD > "$WEBROOT/.stagedirector-version"`. It must be served at
   `<stage url>/.stagedirector-version`. (It reveals only the commit id.)
2. **Report from the terminal** (instant): at the end of the deploy script, call
   `engine/kits/report-deploy.sh <stage>` (copy it into the project). It does nothing
   inside a Stage Director run (`STAGEDIRECTOR=1`) and never fails the deploy.
3. **Version check** (catches everything else): `engine/workflow/stagedirector-observe.yml`
   reads the markers every 30 minutes.

Both write GitHub Deployments in environment `observed-<stage>`. These are **display
only**: the live gate reads `environment=<stage>` and never these, so a deploy made
outside Stage Director can not unlock a push to live. To put such a commit live, push
it through Stage Director (staging first, then the usual code-owner approval).

## Run progress file (self-hosted runner on the dashboard's machine)

When the runner's environment sets `STAGEDIRECTOR_PROGRESS_DIR` (the compose file sets it to
`/home/runner/progress`, mounted from `STAGEDIRECTOR_PROGRESS_HOST_DIR`, default `./progress`),
the workflow's "Note progress on this machine" steps append one JSON line per step to
`<dir>/<owner>~<repo>.jsonl`:

```json
{"run":123,"repo":"example-org/example-site","stage":"staging","commit":"…","action":"deploy","by":"alex","state":"running","step":2,"at":"…","url":"…"}
```

`step` is the dashboard's plain step (0 checking, 2 copying, 3 checking the site); `state` is
`running`, then `passed` / `failed` / `stopped`. A dashboard on the same machine reads the folder
(`STAGEDIRECTOR_RUNNER_PROGRESS=<host dir>`) and follows the run without API calls. Display only:
GitHub stays the record, and is asked once when the run ends. Create the host folder before
starting the runner so the runner user can write to it (`mkdir -p progress && chmod 777 progress`).
