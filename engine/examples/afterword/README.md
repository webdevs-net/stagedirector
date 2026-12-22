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

1. **The packs are a run-time input, mounted from the host.** They are not in the repo,
   not in the image (`holmes-gpt/.dockerignore` excludes them), and the app reads
   `$PACKS_DIR/<teacher>/passages.jsonl` from disk on first use. This was settled by
   [PR #43](https://github.com/afterword-ai/Ernest-Holmes-AI/pull/43) on
   `claude/packs-out-of-git`, open and mergeable at the time of writing; before it, they
   were bundled into the build and a deploy would have needed them before
   `docker build`. The staging compose file follows production: `PACKS_DIR=/app/packs`
   and `./packs:/app/packs:ro`. See "[The packs](#the-packs)".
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

The teachers' passage indexes live in the private `afterword-ai/new-thought-research`,
not in the app repo and not in the image. The app reads them from disk at run time and
**starts fine without them**: a teacher with no index answers in their idiom and quotes
nothing, and the boot log says so (`holmes-gpt/docs/PACKS.md`).

That graceful degradation is exactly why packs are not optional for a deploy. A staging
site whose teachers silently cannot quote looks completely fine. So in
`deploy/stagedirector.sh`, missing packs are a **refusal**, never a quiet success.

The work is split in two, which is the part worth keeping if the rest is rewritten:

- **`stage_packs`** fetches into a scratch directory, before anything on the host has
  changed. Everything that can fail lives here, so a failure is a clean exit `2` with
  the host untouched and the reason on the dashboard.
- **`install_packs`** moves that scratch directory into place, after the backup and just
  before the container that mounts it starts. Whole teacher directories are replaced at
  once, so a half-written index is never served.

It needs `AFTERWORD_PACKS_TOKEN` (a fine-grained, read-only token for the research repo,
held as a secret of the `stagedirector-staging` environment) and a `packs.lock.json` in
the commit pinning which indexes it expects. A commit that pins nothing, with packs
already on the host, is a code-only deploy and leaves the corpus alone.

The fetch body is a marked `>>> fill in <<<` block. Deliberately: how packs reach a host
is undecided and the owner's — a release artifact published from the private repo, or a
checkout of it on the runner. `PACKS.md` records both.

**Two things this configuration does because `PACKS.md` asks for them:**

- **Every deploy records the sha256 of each index**, in the run log and in the state file
  `status --json` reads, so a citation on a page traces to an exact build of an exact
  text. The fill-in block should also check each fetched file against `packs.lock.json`
  and refuse on a mismatch.
- **The backup covers the corpus as well as the code and the database.** Code and corpus
  move independently here, so a rollback that restored the old image but left a newer
  index in place would be serving a pairing that was never deployed. Rollback puts both
  back.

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

## Where staging runs (settled)

**Owner, 2026-12-21: a subdomain on kamatera1, beside the existing vhost.**
`staging.ernestholmes.us`, proxied to `127.0.0.1:5545` by `staging.nginx.conf` in this
folder, while live keeps `ernestholmes.us` on `127.0.0.1:5544`. The runner, Docker and
nginx are all already on that machine, so this adds a vhost and a DNS record and nothing
else.

The hostname appears in exactly two places — `url:` in `stagedirector.yml` and
`server_name` in `staging.nginx.conf` — so moving it later, for instance under
`afterword.netdevs.net` when the new brand gets its home, is a two-line change plus DNS.
Worth knowing: `staging.ernestholmes.us` sits under the *old* brand's domain. That is
the cheap option today, because the Cloudflare zone and the certificate path already
exist there; it is not a statement about where the product is going.

Two things follow from the choice, and both are built in:

- **Staging is behind HTTP Basic auth**, and carries
  `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet, noimageindex` plus a
  `Disallow: /` robots.txt, set at nginx so no change in the app can undo them. Staging
  tends to hold the newest corpus and get the least attention; it should not be readable
  or indexable by anyone who finds the hostname. The smoke test signs in with
  `STAGEDIRECTOR_BASIC_AUTH`, so a protected stage is still really checked.
- **Staging gets its own Anthropic key**, with a small budget. A loop in a test is then a
  small bill, not a live one.

One consequence worth repeating, because it is easy to miss: with nginx in front,
`ADDRESS_HEADER` and `XFF_DEPTH` must be set (they are, in `staging.env.example`), or
every visitor reaches the app as `127.0.0.1` and the per-IP rate limiting in
`src/lib/server/security.ts` becomes one shared bucket for the whole internet. Set
`XFF_DEPTH=2` if the Cloudflare record is proxied rather than DNS-only.

## The decision still open

### One packs directory on the host, or two?

This changes one line in `docker-compose.staging.yml` and what the owner creates on
kamatera1.

**Two directories** (`/srv/projects/holmes-gpt-staging/packs` beside live's own) is what
this configuration does. It means staging can serve a corpus live does not have yet —
which is precisely how a new teacher, or a rebuilt index, gets read and reviewed before
anybody can quote it in public. It costs a second directory and a second sha256 record,
and a corpus then has to be promoted deliberately rather than appearing on both at once.

**One shared directory** is less to keep track of, and a deploy to staging is then only
ever a code deploy. But a corpus cannot be reviewed before live serves it, and a bad
index on staging is the same bad index on live. For a product whose whole claim is
quoting real people accurately with book and page, that is the weaker arrangement.

Recommended: two. It is the arrangement that makes staging worth having for this
particular product, and it is what the files here assume.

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
| `staging.nginx.conf` | kamatera1 `/etc/nginx/sites-available/staging.ernestholmes.us.conf`, symlinked into `sites-enabled/` |

`apply-to-app-repo.sh` copies the first five into a checkout of the app repo and stops
without touching anything if it is not one. It does not commit and does not push.

```bash
engine/examples/afterword/apply-to-app-repo.sh ~/Sites/Ernest-Holmes-AI
```

## Owner steps, by hand

Nothing below can be done from code, and none of it has been done.

1. **kamatera1.** Create `/srv/projects/holmes-gpt-staging/{secrets,packs,backups}`
   (root, mode 0750, group-readable by the runner's user). Fill `.env` from
   `staging.env.example` (0640) and write staging's own Anthropic key into
   `secrets/anthropic_api_key` (0400, owner uid 1001). Do **not** copy live's key or
   live's `ADMIN_PASSWORD`. `packs/` holds the teacher indexes, readable by uid 1001;
   the deploy fills it, but the directory should exist first so Compose does not create
   it as root.
2. **Runner labels.** Add the label `afterword-staging` to the existing kamatera1 runner
   (or register a second one). Make sure a runner labelled `sd-gate` is online — the
   rules check needs it and it touches no host, so host1's will do.
3. **DNS, vhost, certificate** for `staging.ernestholmes.us`:
   - A record (or AAAA) at Cloudflare pointing at kamatera1, **DNS-only** to begin with,
     so certbot's HTTP-01 challenge reaches the host. Turn the proxy on afterwards if
     you want the origin address hidden — and then set `XFF_DEPTH=2`.
   - `htpasswd -c /etc/nginx/.htpasswd-afterword-staging <user>`, then `chown
     root:www-data` and `chmod 640`. Put the same `user:password` into the
     `stagedirector-staging` environment as `STAGEDIRECTOR_BASIC_AUTH`, or every smoke
     test comes back 401 and fails the run.
   - Install `staging.nginx.conf` as
     `/etc/nginx/sites-available/staging.ernestholmes.us.conf`, symlink it into
     `sites-enabled/`, `certbot --nginx -d staging.ernestholmes.us`, then `nginx -t`
     before `systemctl reload nginx`. Keep your SSH session open while you test.
4. **GitHub, `afterword-ai/Ernest-Holmes-AI`:** merge the pull request with the five
   files; add `.github/CODEOWNERS`; turn on branch protection on `main` as listed above;
   create the environment `stagedirector-staging` (deployment branches: default branch
   only) with `AFTERWORD_PACKS_TOKEN` and `STAGEDIRECTOR_BASIC_AUTH`.
5. **GitHub App.** Install Stage Director's GitHub App on the `afterword-ai` account and
   note its installation id.
6. **Stage Director on ovh1**, `deploy/.env`: add `afterword-ai/Ernest-Holmes-AI` to
   `STAGEDIRECTOR_REPOS` and `afterword-ai=<installation id>` to
   `GITHUB_APP_INSTALLATIONS`, then `docker compose up -d` in `deploy/`.
7. **First deploy:** press Update on staging in the dashboard, with live untouched. It
   will refuse with `packs-unimplemented` until the pack fetch is filled in — which is
   the correct behaviour, not a failure to fix in a hurry. To see staging serve before
   that is decided, copy a set of indexes into
   `/srv/projects/holmes-gpt-staging/packs/<teacher>/passages.jsonl` by hand; the deploy
   then leaves them alone and records their sha256.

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
