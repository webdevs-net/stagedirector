# Afterword on Stage Director

> **Written and checked, not run.** Nothing here has touched kamatera1, DNS, GitHub
> settings or the Afterword repo. The files in this folder are copies to drop into
> `afterword-ai/Ernest-Holmes-AI` through a pull request, plus host files the owner
> installs by hand.

Afterword (`afterword-ai/Ernest-Holmes-AI`, public) is a SvelteKit 5 app served from the
repo's `holmes-gpt/` subdirectory, built into a Docker image and run with plain
`docker compose` on **kamatera1**, behind an nginx vhost that proxies `127.0.0.1:5544`
for `ernestholmes.us`.

It has no staging. This adds one, and leaves live exactly as it is.

---

## What Stage Director actually needs from a project

Short answer: **almost everything lives in the app's own repo.** Stage Director holds
only a list of repositories and a way to read GitHub.

| Where | What |
|---|---|
| App repo root | `stagedirector.yml` — the stages, who may push to each, and the command to run for each |
| App repo `.github/workflows/stagedirector.yml` | ~90 lines that *call* Stage Director's shared workflow. Not copied steps: a fix in Stage Director reaches the project without a change here |
| App repo, wherever you like | A deploy command following [`engine/contract.md`](../../contract.md): `deploy`, `rollback`, `status --json`, exit `0`/`2`/other, prints `STAGEDIRECTOR_BACKUP=<id>` |
| App repo `.github/CODEOWNERS` | Who may put things live. Read from the **default branch** only |
| GitHub, app repo | Environments `stagedirector-<stage>` holding that stage's secrets, with deployment branches = default branch only. Branch protection on `main` |
| Self-hosted runners | One labelled `sd-gate` (the rules check), one labelled with each stage's `runner:` value |
| **Stage Director's own side** | `STAGEDIRECTOR_REPOS` gains `afterword-ai/Ernest-Holmes-AI`; `GITHUB_APP_INSTALLATIONS` gains `afterword-ai=<installation id>` (the repo is in a different account from `webdevs-net`). Optionally a line in `stagedirector.local.json` for local mode. **That is all.** |

Two things the dashboard never does, and that no amount of configuration changes: it
never talks to a host, and it never runs the deploy command. It presses a
`workflow_dispatch` button and reads GitHub Deployments, commit statuses, refs and run
logs back.

### What this means for the model of Afterword given to me

Three corrections worth having:

1. **The packs are a build-time input, not a runtime one.** They sit at
   `holmes-gpt/src/lib/server/packs/<teacher>/passages.jsonl` and `npm run build`
   bundles them into the SvelteKit output — the Dockerfile says so in as many words
   ("It now lives in `src/lib/server/packs/holmes/knowledge` and is bundled into the
   build, so no copy is needed"). So a deploy needs the packs **before `docker build`**.
   A host-side volume of pack files would not work without a code change. See
   "[The packs](#the-packs)".
2. **kamatera1 already has a self-hosted runner**, labelled
   `[self-hosted, kamatera1, holmes-gpt]`, and the existing `docker-build-push.yml`
   already deploys live from it with `docker compose … up -d` plus a health poll. The
   staging path below is the same shape, so it is not new ground.
3. **The repo is public.** That matters for the live lock: GitHub Environment *required
   reviewers* are free on public repositories, and are not available on the owner's
   GitHub Pro plan for the private repos the other Stage Director projects use. Afterword
   can therefore have a third live lock the others cannot. See
   "[The live lock](#the-live-lock-and-outside-programmers)".

---

## The stages

| Stage | Who may push | How | Runs where |
|---|---|---|---|
| `local` | nobody | — | the programmer's machine |
| `staging` | developers (write access) | manual for now; `auto` on push to `main` later | kamatera1, Compose project `holmes-gpt-staging`, `127.0.0.1:5545` |
| `live` | **nobody** | — | kamatera1, Compose project `holmes-gpt`, `127.0.0.1:5544` — still updated by `docker-build-push.yml`, untouched |

`live` is `pushers: none`: it appears in the dashboard so the whole path is visible, and
the workflow's gate refuses every deploy, rollback and pin into it, whoever asks. That is
"exists but is not wired to anything yet", enforced rather than merely intended.

## How a staging deploy runs

```
Stage Director button ─▶ workflow: gate job (sd-gate runner; checks who, pins, order)
   ─▶ run job queued for label afterword-staging
kamatera1 runner ─▶ deploy/stagedirector.sh deploy staging
   ─▶ packs present? (else refuse, exit 2, nothing touched)
   ─▶ back up previous image ref + SQLite data  ─▶ STAGEDIRECTOR_BACKUP=<id>
   ─▶ docker build -t afterword-staging:<sha> -f holmes-gpt/Dockerfile holmes-gpt
   ─▶ docker compose -p holmes-gpt-staging … up -d
   ─▶ poll http://127.0.0.1:5545/ until it answers
```

The runner is **on** kamatera1, so there is no SSH, no deploy key and no inbound port —
the same arrangement the live deploy already uses. The image is built on the host and
tagged with the commit, so staging is never "whatever `:latest` happens to be", and a
rollback is just the previous tag plus the data snapshot.

### Kept apart from live

| | Live | Staging |
|---|---|---|
| Compose project | `holmes-gpt` | `holmes-gpt-staging` |
| Server directory | `/srv/projects/holmes-gpt` | `/srv/projects/holmes-gpt-staging` |
| Port (loopback) | 5544 | 5545 |
| Volume | `holmes-gpt-data` (external) | `holmes-gpt-staging_holmes-gpt-staging-data` |
| Image | `ghcr.io/afterword-ai/afterword:latest` | `afterword-staging:<sha>`, built on the host |
| Anthropic key, admin password | live's | staging's own |
| Resource caps | none | 768 MB / 0.75 CPU |

The deploy script refuses outright if the staging Compose project name ever equals
live's, and it never runs `docker compose down`.

---

## The packs

The teachers' passage indexes are moving out of the public repo into a gitignored
`packs/` directory sourced from the private `afterword-ai/new-thought-research`. That
work belongs to another session; this configuration has to *accommodate* it, and does:

- `deploy/stagedirector.sh` has one function, `ensure_packs`, that runs **before**
  `docker build` and is the only place a deploy gets packs.
- If packs are already in the checkout (true today, and true for as long as the move is
  in progress) it does nothing, so this configuration works before and after the move.
- If they are not, it needs `AFTERWORD_PACKS_TOKEN` (a fine-grained, read-only token for
  `afterword-ai/new-thought-research`, held as a secret of the `stagedirector-staging`
  environment) and a `packs.lock.json` at the repo root pinning exactly which packs this
  commit expects.
- With neither, it **refuses** — exit `2`, nothing on the host touched, and the dashboard
  shows the reason. A deploy never silently ships an app with no passages.
- The fetch itself is a marked `>>> fill in <<<` block. Deliberately: the shape of the
  pack source (a release asset, a tag, a git checkout) is the other session's call.

**One thing that must be settled with that session:** because the build bundles the
packs, `packs.lock.json` (or whatever pins them) has to be *in the commit being
deployed*. Otherwise "what is on staging" is the commit plus an unrecorded set of pack
files, and a rollback to an older commit would not restore the packs that went with it.

---

## The live lock, and outside programmers

Today none of this holds: the repo has **no `CODEOWNERS`**, no branch protection, and
live is deployed by a `workflow_dispatch` on `docker-build-push.yml` that anybody with
write access can press.

With this configuration in place and `live` at `pushers: none`, the picture for an
invited programmer with **write** access is:

**They can:**
- push branches, open pull requests, and merge what review rules allow;
- press Update on `staging` in Stage Director, and roll staging back;
- read every run, log and deployment record.

**They cannot:**
- deploy, roll back or pin `live` through Stage Director — the gate refuses a
  `pushers: none` stage before looking at anything else;
- reach live's secrets: an environment's secrets go only to jobs that name that
  environment, and only from the default branch;
- quietly widen their own access, *provided* branch protection requires code-owner review
  on `CODEOWNERS`, `stagedirector.yml`, `.github/workflows/` and `deploy/`.

**They still can, unless the owner acts:** press the existing `docker-build-push.yml`
workflow, which builds and deploys **live**. Adding staging does not take that away.
Closing it means restricting that workflow (move its deploy job behind the same code-owner
check, or delete the job and let Stage Director own live once it is wired).

### What the owner has to set up on GitHub for the lock to hold

1. `.github/CODEOWNERS` with `* @<owner>` — the file in this folder. Nobody else on the
   `*` line.
2. Branch protection on `main`: require a pull request, require review from code owners,
   do not allow force pushes, and do not allow bypassing by administrators.
3. Invite outside programmers with **Write**, never Maintain or Admin (either can change
   protection rules).
4. Environment `stagedirector-staging`, deployment branches = default branch only, with
   `AFTERWORD_PACKS_TOKEN` as its secret.
5. When live is wired later: environment `stagedirector-live` with **required reviewers =
   the code owners**. The repo is public, so this is available — a genuinely stronger
   lock than the other Stage Director projects can have.
6. The known limit stands and is worth deciding on now: the approval check trusts
   GitHub's record of *who created* the approval status, and cannot tell a person from a
   script using that person's sign-in. The fix is a separate sign-in for agents — a
   fine-grained token without "Commit statuses: write" and "Actions: write" on this repo.
   See [`engine/contract.md`](../../contract.md#known-limit-tools-signed-in-as-a-code-owner).

---

## The decision nobody has made yet

**Where staging runs, and on what hostname.** This configuration deliberately stops
short:

- `stagedirector.yml`'s staging stage has **no `url:` and no `smokeTest:`**, so Stage
  Director runs no HTTP smoke test against it. The deploy is still proved, by the
  script's own health poll on `127.0.0.1:5545` on the host.
- Nothing here creates an nginx vhost, a DNS record or a certificate.

The obvious candidate is a subdomain on kamatera1 beside the existing vhost — the runner,
Docker and nginx are all already there, and it costs nothing new. It is not the only one
(a separate small host keeps a staging mistake off the live machine entirely), and it is
the owner's call. Two things follow from the choice and should be decided with it:

- **Who may see staging.** It portrays named historical people with AI; a staging copy
  with half-built packs should not be publicly readable or indexable. HTTP Basic auth is
  the cheapest (Stage Director supports it: `STAGEDIRECTOR_BASIC_AUTH` as `user:password`
  in the environment, so smoke tests can still sign in). Cloudflare Access is the other.
- **Whether staging gets its own Anthropic key.** It should. A staging key with a small
  budget is the difference between a loop in a test and a live bill.

Once settled: fill in `url:` and `smokeTest:` on the staging stage, switch `trigger:` to
`auto`, and uncomment the `push:` block in the workflow file.

---

## Files, and where each goes

| File here | Goes to |
|---|---|
| `stagedirector.yml` | `Ernest-Holmes-AI` repo root |
| `workflow-stagedirector.yml` | `Ernest-Holmes-AI` `.github/workflows/stagedirector.yml` |
| `stagedirector.sh` | `Ernest-Holmes-AI` `deploy/stagedirector.sh` (chmod +x) |
| `docker-compose.staging.yml` | `Ernest-Holmes-AI` `holmes-gpt/docker-compose.staging.yml` |
| `CODEOWNERS.example` | `Ernest-Holmes-AI` `.github/CODEOWNERS` (fill in the login) |
| `staging.env.example` | kamatera1 `/srv/projects/holmes-gpt-staging/.env` (filled in, never committed) |

`apply-to-app-repo.sh` copies the first five into a checkout of the app repo and stops
without touching anything if it is not one. It does not commit and does not push.

```bash
engine/examples/afterword/apply-to-app-repo.sh ~/Sites/Ernest-Holmes-AI
```

## Owner steps, by hand

Nothing below can be done from code, and none of it has been done.

1. **kamatera1.** Create `/srv/projects/holmes-gpt-staging/{secrets,backups}` (root, mode
   0750, group-readable by the runner's user). Fill `.env` from `staging.env.example`
   (0640) and write staging's own Anthropic key into `secrets/anthropic_api_key` (0400,
   owner uid 1001). Do **not** copy live's key or live's `ADMIN_PASSWORD`.
2. **Runner labels.** Add the label `afterword-staging` to the existing kamatera1 runner
   (or register a second one). Make sure a runner labelled `sd-gate` is online — the
   rules check needs it and it touches no host, so host1's will do.
3. **DNS, vhost, certificate** for whatever hostname is chosen — after the decision
   above, not before.
4. **GitHub, `afterword-ai/Ernest-Holmes-AI`:** merge the pull request with the five
   files; add `.github/CODEOWNERS`; turn on branch protection on `main` as listed above;
   create the environment `stagedirector-staging` (deployment branches: default branch
   only) with `AFTERWORD_PACKS_TOKEN`, and `STAGEDIRECTOR_BASIC_AUTH` if staging gets a
   password.
5. **GitHub App.** Install Stage Director's GitHub App on the `afterword-ai` account and
   note its installation id.
6. **Stage Director on ovh1**, `deploy/.env`: add `afterword-ai/Ernest-Holmes-AI` to
   `STAGEDIRECTOR_REPOS` and `afterword-ai=<installation id>` to
   `GITHUB_APP_INSTALLATIONS`, then `docker compose up -d` in `deploy/`.
7. **First deploy:** press Update on staging in the dashboard, with live untouched. It
   will refuse with `packs-unimplemented` until the pack fetch is filled in — which is
   the correct behaviour, not a failure to fix in a hurry.

## Turning live on later

A separate, deliberate change, and the owner's to make:

- `stagedirector.yml`: live becomes `pushers: code-owners`, `trigger: manual`, with
  `deploy` / `rollback` / `status` commands and `runner: afterword-live`.
- `deploy/stagedirector.sh`: write the live half, which refuses today. Live's data volume
  is `external: true` and must stay that way.
- Environment `stagedirector-live` with required reviewers.
- Decide what happens to `docker-build-push.yml`'s deploy job, so there is one way to
  reach live and not two.

Until all of that is done, live is reached the way it always was, and no button in Stage
Director can touch it.
