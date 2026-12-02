# Changelog

Stage Director follows [Semantic Versioning](https://semver.org/). While the version is 0.x,
a minor bump (0.6.0) can include breaking changes; a patch bump (0.5.1) is fixes only.
Add notes under **Unreleased** in every PR; they move under a version number on release.

## Unreleased

- Put live skips what has nothing to do: no cache clear when the code was already there, no content step (and no backup) when the preview changes no pages or posts. The summary names each skipped step; **Put live with this content** is disabled for an empty preview.
- Put live is one run: on the last stage the go-live check (`tools.preflight`) runs first and stops Put live before anything changes when it fails (amber "Not put live: the go-live check failed" with a **Put live anyway** for code owners); and the Push content page has **3. Put live with this content**, which deploys the approved commit and then applies the previewed content in the same run (a code owner in person; the code stays live if the content step fails). A plain Apply and Preview work as before.
- Check before going live: a toolbox tile runs `tools.preflight` (`action: preflight`) on the last stage. Read-only; the run summary shows each check (`STAGEDIRECTOR_PREFLIGHT=` lines) and the run passes only when Put live would go through. Code owners start it; Claude sessions may ask. Found on the Maria's Place go-live (1 Dec 2026): seven refusals were found by real deploys, and the first Put live took 71 minutes to get through.
- Push content to live: a toolbox tile opens a page with **Preview** (`action: content-preview`: export the stage before live, dry-run the import on live, list what would be updated, created or skipped) and **Apply** (`action: content-apply`: write exactly that export to live). Both run only on the last stage and need `tools.pushContent` (`preview`, `apply`). Apply is a code owner's press only: never a Claude session (not even as a request) or a bot, never while live is pinned, and only on the newest preview that passed, is under a day old and has not been applied; the workflow's gate checks all of it again from GitHub (new optional input `preview_run`) and hands the apply command the export path and sha256 from the preview's "Content preview" annotation. Each apply records preview run, export, sha, backup path, counts and who approved it (run summary + "Content applied" annotation). Projects need the new short workflow file (two new actions and the `preview_run` input).
- Fix: a deploy refused before it changed anything no longer reads as a broken, rolled-back site. When the deploy command exits 2 (the run log says "Deploy command refused"), the stage has work not in git, or "Check rules" refuses, the run window and the Updating page now say "Not put live: Stage Director stopped before changing anything" (or "<Stage> not updated: …") with the reason from the log, tick no step after the refusal, drop the progress bar and "Usually a minute or two", and skip "Checks after the update". History and the full record say "update refused" with an amber dot, and the project page shows an amber banner instead of a red one. The workflow now also posts a "Deploy refused" error annotation ("Refused before changing anything on <stage>: <the deploy command's ERROR line>"), so the dashboard reads the reason from GitHub's annotations instead of downloading the run log; for workflow copies made before this, it still falls back to the log. Projects using the full copy (`stagedirector-full.yml`) get the annotation once they copy the file again. Found when a Maria's Place live deploy was refused over server edits on live and the page said "Something went wrong — undone" with every step ticked and "Everything checked out".
- Projects owned by another GitHub organization or account copy the generated full workflow, `engine/workflow/stagedirector-full.yml` (`scripts/build-full-workflow.sh`; a test keeps it in sync). GitHub gives a called workflow none of the caller's secrets across owners, not even environment secrets, so the short file left Maria's Place (netdevs-net) without its SSH key and staging deploys failed with `Permission denied (publickey)`. The run now warns when a called workflow got no secrets.
- Inquire tab on each project: asks every stage URL in its stagedirector.yml whether it answers (status and time), shows its runner label and, on localhost, where the checkout lives. Ported from #42; the rest of #42 (local runners by default, Copy live to staging) was already on main.
- Fix: a refused or failed release no longer uses up the code owner's approval. The dashboard counted every press of Release as using it (its own record says "queued" and is never updated), so after a refused run the page asked to approve again although the engine's gate still accepted the approval. Now an approval is used up only when the approved commit actually landed on the stage (a GitHub Deployment there ending in success). Found when Loquio's first Release to users was refused by the macOS `date` bug.
- New look, calmer and less "generated": IBM Plex Sans replaces Nunito (Plex Mono for branch names), no extra-bold text, 12px corners on cards and 8px on buttons instead of 18-32px blobs, 1px borders instead of drop shadows and coloured button glows, lighter tints, sentence-case labels instead of letter-spaced capitals, 44px buttons. Adds a dark mode that follows the system setting; all colours are now tokens in `globals.css` (`bg-card`, `text-teal-fg`, `bg-track` ...). Logo and icon unchanged.
- Copy live to staging tile runs `tools.copyLiveToStaging` (`action: copy-live`) on the staging stage only: never the first or live stage, developers stages only, not while pinned; smoke test after.
- Projects call Stage Director's workflow instead of copying it. The jobs now live in `.github/workflows/stagedirector.yml` here (`on: workflow_call`); `engine/workflow/stagedirector.yml` is the short file a project copies: its push branch, the dashboard's buttons, the run title, token permissions (`actions: write` for an app) and the one-at-a-time lock, then one job that calls the shared workflow with `secrets: inherit`. A fix here now reaches every project that calls it, with no change in the project. Projects that copied the whole file keep working as before until they swap it for the short one. Job names on GitHub read "Stage Director / Check rules"; the dashboard already matches them. Found when the macOS `date` fix had to be made twice (here and in Loquio's copy).
- Workflow: the approval file's expiry works on macOS runners too (it used GNU `date -d`, which macOS rejects, so live deploys on a Mac runner were refused as "expired"). Found releasing Loquio on its Mac runner.
- Local first: every job Stage Director starts now runs on your own self-hosted runners unless a project opts in to GitHub's machines. **What changes for a project that sets nothing:** "Check rules" used to run on GitHub's machines; it now runs on a runner labelled `sd-gate`, and the dashboard always sends `gate_runner` (self-hosted unless `gateRunner: github`). Projects need a runner with that label, or `gateRunner: github` to keep the old behaviour. Stages already needed a `runner:` label; `runner: github` stays the opt-in. A workflow copied before `gate_runner` existed is started without it, as before. The optional version check (`stagedirector-observe.yml`) also runs on `sd-gate` unless the repo variable `STAGEDIRECTOR_OBSERVE_RUNNER=github`. Examples and docs now show local runners as the normal path.
- Runners view: "Engines and servers" and each project page list the project's self-hosted runners (name, online/offline, labels) and warn plainly when "Check rules" or a stage needs a label no online runner has, or when a project still sends jobs to GitHub's machines. Read-only; uses the same cached runner list as the offline banner. Needs Administration: read.
- Fix: with `GITHUB_APP_ID` set but no App key, the dashboard runs on a token, but the History page still asked GitHub as an App and failed with "A JSON web token could not be decoded". It now follows the identity actually in use.
- A GitHub App dashboard can list repos from more than one account (`netdevs-net/*` and `webdevs-net/loquio`): each request uses the installation of the repo's owner, from `GITHUB_APP_INSTALLATIONS="owner=id ..."`, else looked up on GitHub, else `GITHUB_APP_INSTALLATION_ID`.

- A failed run now says so. History shows "Beta update failed" (not "Beta updated"), with GitHub's reason (for example "Actions billing is blocked"); the project page shows a red banner while a stage's newest update failed and nothing has succeeded since. Found pressing Build on Loquio while its GitHub billing was blocked.
- App projects: the review page says "Before you release it to users" and "To-do after releasing", and shows the list of changes instead of website screenshots.
- Apps on the dashboard (first: Loquio desktop). In `stagedirector.yml`: `type: app` changes the words ("Release to users", "Download the beta", "Released") and hides the website-only tools (out of sync, Save a backup, Copy live to staging, site watch); `host: none` skips the SSH key and Tailscale steps, so a stage that publishes a GitHub Release needs no host secrets; `timeoutMinutes` (up to 360) lets a deploy that builds an app run longer than 45 minutes. The version tag (`v1.4.0`) shows next to the short commit on stage cards and the home list. An app project sets `actions: write` in its copy of the workflow (one marked line) so its deploy command can start and follow its own release workflow; websites keep `actions: read`. An app's beta is built from a chosen release tag (a list of the newest `v*` tags on the branch), so the deployment, the approval and the release all use the tag's commit even when other pull requests merged after tagging.
- Review page: real before/after screenshots. Deploys photograph the stage's pages and live's (desktop and phone) as a run artifact; the dashboard shows them side by side. Runner image includes Chromium (`WITH_BROWSER=false` to leave out).
- Logo: director's chair with a star (docs/brand/stage-director-logo.svg) and star-tile icon; brand section in CLAUDE.md; favicon, home header and README now use it
- The repo moved to `webdevs-net/stagedirector`; links updated.
- Shared workflow (`.github/workflows/stagedirector.yml`): an automatic (push) deploy that waited for a runner now checks, once it starts, that its commit is still the head of the branch. If newer commits landed meanwhile it stops without failing, so an old commit can no longer overwrite staging. Deploys started from the dashboard are unchanged.
- Dashboard: a run stuck in the queue says how long it has waited ("Waiting for a runner 12 min"), and the project page says when no runner at all has a stage's label.

## 0.5.0 (2026-11-19)

First versioned release. Everything below shipped before versioning started.

### Dashboard
- Home screen for many projects: grouped by client, search, filters, stars, a "Waiting on you" banner, coloured stage bars (#1, #26)
- Project page: everyday work, a plain-English summary for each waiting change, banners, status colours that match the real state (#5, #21, #26)
- Run window and dimmed project that follow the real GitHub Actions run (#3)
- Pin a version to freeze a stage (#6)
- Claude asks, a person approves (#9)
- Activity record across projects, with CSV download (#10)
- Live refresh, local mode, detection of deploys made outside Stage Director (#20)
- Fast pages: cached GitHub reads, a rate-limit gateway, `/usage` (#22, #23)
- `npm run dev:live` reads the GitHub App key from 1Password (#25)
- Sales-style README with fresh screenshots; setup moved to `docs/SETUP.md` (#1, #28)

### Engine and runner
- Portable Docker Compose runner bundle, kept current, with troubleshooting (#2, #17)
- Dashboard container for ovh1, reachable over Tailscale only (#4)
- Checks before and after: pages load, login works, no PHP errors (#7)
- No-downtime switch: release folders, atomic swap, instant undo (#8)
- Save a backup from the Toolbox (#14, #16)
- Meru: locked deploy keys on port 2222; Tailscale SSH stays for people (#18)
- Quiet pull-only runners: on-demand ephemeral runner and per-stage deploy broker (#19)
- Optional "Check rules" on a self-hosted runner (#24)
- Runner health and self-healing (#27)

### Fixes
- Safety net keeps working under GitHub's `bash -e` (#11)
- Smoke test fails on a 401 instead of passing unchecked (#12)
- Handled 404s no longer logged as errors (#13)
- Fuller tests (fake GitHub, browser tests, CI) and the bugs they found (#15)
