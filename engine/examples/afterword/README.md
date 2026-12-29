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
   [PR #46](https://github.com/afterword-ai/Ernest-Holmes-AI/pull/46) on
   `claude/packs-out-of-git`, open and mergeable at the time of writing. (It opened as
   #43, which was closed when the branch was rebased; same work.) Before it, the indexes
   were bundled into the build and a deploy would have needed them before
   `docker build`. The staging compose file sets `PACKS_DIR=/app/packs` as production
   does, and mounts live's directory read-only. See "[The packs](#the-packs)".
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
| Passage indexes | `/srv/projects/holmes-gpt/packs` | the same directory, mounted read-only |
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

Staging shares live's corpus (owner, 2026-12-21 — see
[Packs: staging shares live's corpus](#packs-staging-shares-lives-corpus-settled) for
what that costs and how to undo it). The practical effect on this stage is simple:

- **`verify_packs`** is all there is. It checks the indexes exist under
  `/srv/projects/holmes-gpt/packs` and refuses — exit `2`, host untouched, reason on the
  dashboard — if they do not.
- **Nothing on this stage writes packs.** No fetch, no install, no pack rollback, and no
  `AFTERWORD_PACKS_TOKEN`. A staging run that could write the shared directory would be
  changing what the live site quotes.
- **Every deploy records the sha256 of each index**, in the run log, in the state file
  that `status --json` reads, and as `packs.sha256` in the backup — so a citation traces
  to an exact build of an exact text, and so staging's own log says which corpus live
  was serving when that deploy ran. `PACKS.md` asks for this. Note what the record can
  and cannot do here: on staging it is a **witness**, not a gate. Only the stage that
  writes packs can refuse a corpus for failing a checksum, and that is live. Staging's
  record confirms what live already decided, which is still worth having — it is how you
  tell, later, which corpus an answer you read on staging was quoting.
- **The backup holds no copy of the corpus**, because this stage cannot change it and a
  rollback therefore has nothing to put back.

When live is wired to Stage Director, the fetch belongs *there*: a live deploy is the
thing allowed to change the corpus, and it is where `AFTERWORD_PACKS_TOKEN`,
`packs.lock.json` and a sha256 check against it should live. How packs reach the host at
all is still open and the owner's — a release artifact published from the private repo,
or a checkout of it on the runner; `PACKS.md` records both. Until then the files get
there by hand, as they do for live today.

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
   `STAGEDIRECTOR_BASIC_AUTH` as its secret. The pack token belongs on the live
   environment when live is wired, not here: staging only reads the corpus.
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

## Packs: staging shares live's corpus (settled)

**Owner, 2026-12-21: one packs directory, live's.** Staging mounts
`/srv/projects/holmes-gpt/packs` read-only at `/app/packs`, so it quotes exactly what
live quotes. There is one corpus on the machine and one sha256 record.

**What that forces, and why it is not negotiable within the choice:** staging is
*read-only* on packs. `deploy/stagedirector.sh` has no pack fetch, no install and no
pack rollback — only `verify_packs`, which checks the indexes are there and refuses the
deploy if they are not. If a staging deploy could write to a shared directory, then a
staging deploy would change what the live site quotes: a change to live, made by a
staging run, which is the one thing staging-first exists to prevent. Sharing the
directory is a decision about the corpus; it is not a licence for staging to edit live.

So the corpus is changed by a live deploy (not wired yet) or by the owner on the host,
and never by anything Stage Director does to staging.

**What this is good for.** A code change is tested against the real corpus, not a copy
that has drifted. The `/api/chat` answers you read on staging are the answers live would
give. And there is only one set of files to keep readable and to account for.

**What it costs.** A new or rebuilt index cannot be reviewed on staging before live
serves it, because by the time the file is in the shared directory live is already
serving it. For a new teacher, or a re-cleaned text, the review has to happen before the
file reaches that directory — in the research repo, or on a local checkout with
`PACKS_DIR` pointed somewhere else, or by giving staging its own directory for that
piece of work.

**If that becomes the thing that hurts**, it is two lines back: `./packs` in
`holmes-gpt/docker-compose.staging.yml`, and `PACKS_SHARED_WITH_LIVE=0` with a fetch in
`deploy/stagedirector.sh`. `verify_packs` already refuses if the two ever disagree, so a
half-done switch fails loudly instead of quietly serving an empty corpus.

### Consequences on the host

- `/srv/projects/holmes-gpt/packs` must be readable by **uid 1001** inside staging's
  container as well as live's. They are the same uid, so if live can read it staging
  can, but the directory itself is under `/srv/projects/holmes-gpt`
  (`root:actions-runner 0750`) — check staging's container actually sees the files after
  the first deploy rather than assuming it.
- Staging's own directory therefore holds `.env`, `secrets/` and `backups/` only. No
  `packs/`; if one appears there it is doing nothing and should be removed, because the
  mount is absolute.
- A staging backup records `packs.sha256` — which corpus that deploy ran against — but
  no copy of the files. There is nothing for a staging rollback to put back.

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
To work through them on the host, use [SETUP-CHECKLIST.md](SETUP-CHECKLIST.md): the same
steps as tickable boxes, with the commands and the order they have to happen in.

1. **kamatera1.** Create `/srv/projects/holmes-gpt-staging/{secrets,backups}` (root,
   mode 0750, group-readable by the runner's user). Fill `.env` from
   `staging.env.example` (0640) and write staging's own Anthropic key into
   `secrets/anthropic_api_key` (0400, owner uid 1001). Do **not** copy live's key or
   live's `ADMIN_PASSWORD`. No `packs/` here: staging mounts live's, read-only. Make
   sure `/srv/projects/holmes-gpt/packs` exists and holds at least one
   `<teacher>/passages.jsonl`, or the first deploy refuses with `packs-missing`.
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
   only) with `STAGEDIRECTOR_BASIC_AUTH`. No pack token is needed on this stage: staging
   never fetches a corpus.
5. **GitHub App.** Install Stage Director's GitHub App on the `afterword-ai` account and
   note its installation id.
6. **Stage Director on ovh1**, `deploy/.env`: add `afterword-ai/Ernest-Holmes-AI` to
   `STAGEDIRECTOR_REPOS` and `afterword-ai=<installation id>` to
   `GITHUB_APP_INSTALLATIONS`, then `docker compose up -d` in `deploy/`.
7. **First deploy:** press Update on staging in the dashboard, with live untouched. If
   live's packs directory is populated, this should go all the way through; if it is
   not, the run refuses with `packs-missing` and changes nothing. Afterwards, check that
   staging's container really can read the shared directory — the run log lists an
   sha256 per index, and an empty list there means the mount is visible but the files
   are not readable by uid 1001.

## Turning live on later

A separate, deliberate change, and the owner's to make:

- `stagedirector.yml`: live becomes `pushers: code-owners`, `trigger: manual`, with
  `deploy` / `rollback` / `status` commands and `runner: afterword-live`.
- `deploy/stagedirector.sh`: write the live half, which refuses today. Live's data volume
  is `external: true` and must stay that way.
- Environment `stagedirector-live` with required reviewers, and the pack secrets:
  a live deploy is the run that should be allowed to change the corpus, so
  `AFTERWORD_PACKS_TOKEN`, `packs.lock.json` and the sha256 check belong on that stage.
  The check in particular only has teeth there: refusing an index for failing a checksum
  is something only the stage that writes indexes can do. Everywhere else the sha256 is
  a record of what live already decided.
- Decide what happens to `docker-build-push.yml`'s deploy job, so there is one way to
  reach live and not two.

Until all of that is done, live is reached the way it always was, and no button in Stage
Director can touch it.
