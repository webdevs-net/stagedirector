# Afterword staging: setup checklist

Every box below is a hand step. **None of it has been done**, and none of it can be done
from this repo — Stage Director writes setup scripts and docs, it does not run them
against servers.

The prose version, with the reasoning behind each choice, is in
[README.md](README.md). This file is the tick-list to work from while you are on the
host. Work top to bottom: later sections assume the earlier ones are done.

Conventions below: `$` is your own shell on kamatera1, `#` means run it as root (or with
`sudo`). Live is `/srv/projects/holmes-gpt` on port 5544; staging is
`/srv/projects/holmes-gpt-staging` on port 5545. The two share one thing on purpose —
the packs directory — and nothing else.

---

## 1. kamatera1: the staging server directory

- [ ] Create the directories.

      # mkdir -p /srv/projects/holmes-gpt-staging/{secrets,backups}
      # chmod 0750 /srv/projects/holmes-gpt-staging

- [ ] Make them readable by the runner's user (the account the self-hosted GitHub runner
      runs as). Group-read is enough; the runner never needs to own them.
- [ ] Write `/srv/projects/holmes-gpt-staging/.env` from
      [`staging.env.example`](staging.env.example), `chmod 0640`.
  - [ ] `ADMIN_PASSWORD` — staging's **own**, not live's.
  - [ ] Leave `ADDRESS_HEADER` / `XFF_DEPTH` / `PROTOCOL_HEADER` / `HOST_HEADER` on.
        Without them every visitor arrives as 127.0.0.1 and the per-IP rate limiter in
        `src/lib/server/security.ts` becomes one shared bucket for the whole internet.
  - [ ] `XFF_DEPTH=1` while the DNS record is DNS-only. **`2` once you turn the
        Cloudflare proxy on** — see step 3.
- [ ] Write staging's own Anthropic key, one line, no trailing newline fuss:

      # install -m 0400 -o 1001 /dev/null /srv/projects/holmes-gpt-staging/secrets/anthropic_api_key
      # vi /srv/projects/holmes-gpt-staging/secrets/anthropic_api_key

  - [ ] Not live's key. A staging loop that burns tokens should bill a key you can
        revoke on its own.
- [ ] Do **not** create `packs/` here. Staging mounts live's, read-only.
- [ ] Check live's corpus is actually populated, or the first deploy refuses with
      `packs-missing` and changes nothing:

      $ ls /srv/projects/holmes-gpt/packs/*/passages.jsonl

- [ ] Check uid 1001 can read it — the mount being visible is not the same as the files
      being readable:

      # sudo -u '#1001' head -c1 /srv/projects/holmes-gpt/packs/*/passages.jsonl >/dev/null && echo readable

---

## 2. kamatera1: runners

- [ ] Add the label `afterword-staging` to the existing kamatera1 runner (Settings →
      Actions → Runners → the runner → Labels), or register a second runner with it.
      The deploy job targets that label.
- [ ] Make sure a runner labelled `sd-gate` is online. The rules check needs it, and it
      touches no host, so host1's runner will do.

---

## 3. DNS, certificate, vhost

Order matters here. [`staging.nginx.conf`](staging.nginx.conf) names
`/etc/letsencrypt/live/staging.ernestholmes.us/…`, so installing it whole before the
certificate exists makes `nginx -t` fail — and a failing config file in `sites-enabled/`
takes **live** down with it on the next reload. Get the certificate first.

- [ ] Cloudflare: A (or AAAA) record `staging.ernestholmes.us` → kamatera1,
      **DNS-only / grey cloud** for now, so the HTTP-01 challenge reaches the host.
- [ ] Confirm it resolves to the right address before going further.

      $ dig +short staging.ernestholmes.us

- [ ] Install the vhost **with the `443` server block commented out**, so only the
      port-80 block (which carries the ACME location) is live:

      # cp staging.ernestholmes.us.conf /etc/nginx/sites-available/
      # ln -s ../sites-available/staging.ernestholmes.us.conf /etc/nginx/sites-enabled/

- [ ] `nginx -t`, then reload. **Keep your SSH session open from here until the end of
      this section.**

      # nginx -t && systemctl reload nginx

- [ ] Get the certificate by webroot — `--nginx` would rewrite the file you just
      installed, and `--standalone` would need port 80 free, which means stopping nginx
      and with it live:

      # certbot certonly --webroot -w /var/www/html -d staging.ernestholmes.us

- [ ] Uncomment the `443` block, then `nginx -t && systemctl reload nginx` again.
- [ ] Basic auth, so staging is not readable by anyone who finds the name:

      # htpasswd -c /etc/nginx/.htpasswd-afterword-staging <user>
      # chown root:www-data /etc/nginx/.htpasswd-afterword-staging
      # chmod 640 /etc/nginx/.htpasswd-afterword-staging

- [ ] Keep that `user:password` — step 4 needs the identical pair, or every smoke test
      comes back 401 and fails the run.
- [ ] Optional, afterwards: turn the Cloudflare proxy on (orange cloud) to hide the
      origin address — and then set `XFF_DEPTH=2` in staging's `.env` and redeploy.

> `nginx -t` has never been run against this config. There is no nginx on the machine it
> was written on, so treat the first `nginx -t` as a real check, not a formality.

---

## 4. GitHub: `afterword-ai/Ernest-Holmes-AI`

- [ ] Merge the pull request carrying the five app-repo files (`stagedirector.yml`,
      `.github/workflows/stagedirector.yml`, `deploy/stagedirector.sh`,
      `holmes-gpt/docker-compose.staging.yml`, `.github/CODEOWNERS`). Apply them with
      [`apply-to-app-repo.sh`](apply-to-app-repo.sh) if they are not in a branch yet.
- [ ] `.github/CODEOWNERS` present on the default branch, with a `*` line naming the
      people who may ever push live. The live gate reads that line and nothing else.
- [ ] Branch protection on `main`.
- [ ] Create the environment **`stagedirector-staging`**, deployment branches: default
      branch only.
  - [ ] Secret `STAGEDIRECTOR_BASIC_AUTH` = the exact `user:password` from step 3.
- [ ] No pack token on this stage. Staging never fetches a corpus; it reads live's.

---

## 5. GitHub App and Stage Director on ovh1

- [ ] Install Stage Director's GitHub App on the `afterword-ai` account.
- [ ] Note the installation id (it is in the URL of the installation's settings page).
- [ ] On ovh1, in `deploy/.env`:
  - [ ] add `afterword-ai/Ernest-Holmes-AI` to `STAGEDIRECTOR_REPOS`
  - [ ] add `afterword-ai=<installation id>` to `GITHUB_APP_INSTALLATIONS`
- [ ] Restart:

      $ cd deploy && docker compose up -d

- [ ] Afterword appears in the dashboard, with `local`, `staging` and `live`.

---

## 6. First deploy

- [ ] Press **Update** on staging in the dashboard. Live is untouched by this — the live
      stage is `pushers: none` and Stage Director refuses it before any other check.
- [ ] Watch the run. If live's packs directory is empty the run refuses with
      `packs-missing` and changes nothing on the host; fix step 1 and press Update again.
- [ ] In the run log, check the sha256 list — one line per teacher index. An **empty
      list there means the mount is visible but the files are not readable by uid 1001**,
      which is the failure that looks like success: the app boots, answers, and quietly
      never quotes anything.
- [ ] Open https://staging.ernestholmes.us/ — basic auth prompt, then the app, with the
      staging marker showing (`PUBLIC_STAGE=staging`).
- [ ] Ask a question and confirm an answer comes back **with a quotation**. That is the
      real proof the shared corpus is working.
- [ ] Confirm live is still live and unchanged: https://ernestholmes.us/.

---

## What this checklist deliberately does not do

- **Nothing turns live on.** Live stays `pushers: none`; it is still deployed by the
  app repo's own `.github/workflows/docker-build-push.yml`, exactly as before. Wiring it
  is a separate decision — see "Turning live on later" in [README.md](README.md).
- **Nothing writes to the shared packs directory.** Staging mounts it `:ro` and the
  deploy script has no fetch, no install and no pack rollback on this stage. Live
  remains the only place a corpus is written.
