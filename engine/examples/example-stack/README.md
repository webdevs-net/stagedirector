# Example Stack on Stage Director (priority target)

> **Written and linted, not run.** Nothing here has touched host2, Cloudflare or GitHub settings.
> Files here are copies to drop into the Example Stack repo through a PR, plus host files the owner installs.

Example Stack staging is where changes are previewed before production. It runs **next to live on
host2**, as its own Compose project, and sends mail the same way live does, but only to test
contacts.

## How a deploy reaches host2

```
Stage Director button ─▶ workflow: gate job (own runner, sd-gate; checks code-owner approval for live)
   ─▶ run job queued for label example-stack-staging / example-stack-live
host2, timer every 20 s ─▶ "job queued for my label?" ─▶ ephemeral runner container (one job)
   ─▶ deploy/stagedirector.sh ─▶ /run/stagedirector/example-stack-<stage>.sock (deploy broker)
   ─▶ stagedirector-remote example-stack <stage>    (fixed by the socket, not the caller)
        guard ─▶ git checkout <sha> ─▶ docker compose -p <project> up -d --build ─▶ health ─▶ auto-rollback
```

Nothing reaches into host2: no deploy port and no deploy SSH keys, so Tailscale SSH stays on
for people. No runner exists while nothing is queued, and a job's runner can only ask the broker
for `deploy <sha>`, `rollback <id>` or `status` of its one stage. Setup: `kits/runner-broker/README.md`.

The GitHub-hosted path below (Tailscale + forced-command SSH) still works as an opt-in with `runner: github`.

## Keep Tailscale SSH for people, give deploy jobs their own locked port

Tailscale SSH (`tailscale up --ssh`) answers port 22 on host2's tailnet address itself and
**never reads `authorized_keys`**, so the forced command would not apply there. Keep it for
people, and send deploy jobs to the server's own `sshd` on **port 2222**, which only the tailnet
can reach and where every key is locked to `stagedirector-remote`.

**1. Tailscale access rules** (admin console > Access controls). Tag host2 (e.g. `tag:host2`)
and the deploy job joins as `tag:ci` (set in the workflow). `tag:ci` may reach only port 2222,
and no `ssh` rule may name it, so it can never get a Tailscale SSH shell:

```jsonc
"grants": [
  // deploy jobs: the locked port only
  {"src": ["tag:ci"], "dst": ["tag:host2"], "ip": ["tcp:2222"]}
],
"ssh": [
  // people only; never list tag:ci or autogroup:tagged here
  {"action": "check", "src": ["autogroup:member"], "dst": ["tag:host2"], "users": ["autogroup:nonroot", "root"]}
]
```

**2. `sshd` on 2222 for the deploy user only.** `/etc/ssh/sshd_config.d/stagedirector.conf`:

```
# Port 22 stays (public sshd as today); 2222 is added for Stage Director.
Port 22
Port 2222
Match LocalPort 2222
    AllowUsers stagedirector
    AuthenticationMethods publickey
    PasswordAuthentication no
    KbdInteractiveAuthentication no
    PermitTTY no
    AllowTcpForwarding no
    AllowAgentForwarding no
    AllowStreamLocalForwarding no
    X11Forwarding no
    PermitTunnel no
```

Before restarting: `sudo sshd -T | grep -i '^port'` (both ports, no duplicates) and
`sudo sshd -t`. On Ubuntu 22.10+ sshd is socket-activated: `sudo systemctl daemon-reload &&
sudo systemctl restart ssh.socket`. Keep your current SSH session open while you test.

**3. Firewall: 2222 from the tailnet only.** `sudo ufw allow in on tailscale0 to any port 2222
proto tcp` and no public rule for 2222 (also block it in the Vultr firewall, if one is used).

**4. Locked keys.** User `stagedirector` (no sudo, not in the `docker` group; `stagedirector-remote`
does the privileged steps). One key per stage in `~stagedirector/.ssh/authorized_keys`:

```
command="/usr/local/bin/stagedirector-remote example-stack staging",restrict ssh-ed25519 AAAA... stagedirector-example-stack-staging
command="/usr/local/bin/stagedirector-remote example-stack live",restrict ssh-ed25519 AAAA... stagedirector-example-stack-live
```

`restrict` turns off shells, ttys, forwarding and file transfer; the key can only start that
script, and the script only accepts `deploy <sha>`, `rollback <id>` or `status`.

**5. GitHub side.** Per environment: `STAGEDIRECTOR_SSH_KEY` = that stage's private key.
Repo variable `STAGEDIRECTOR_KNOWN_HOSTS` with the port in brackets:
`[host2.<tailnet>.ts.net]:2222 ssh-ed25519 AAAA...` (from `ssh-keyscan -p 2222 <host>`).
`deploy/stagedirector.sh` connects to `STAGEDIRECTOR_HOST` on `STAGEDIRECTOR_PORT` (default 2222).

**6. Prove the lock before the first deploy** (from a tailnet device, with the staging key):

```bash
ssh -p 2222 -i staging_key stagedirector@host2 id         # must print the script's refusal, not uid=
ssh -p 2222 -i staging_key -t stagedirector@host2          # no shell
ssh -p 2222 -i staging_key -N -L 9999:127.0.0.1:58088 stagedirector@host2   # forwarding refused
ssh -p 2222 -i staging_key stagedirector@host2 status     # works
```

And from a `tag:ci` node, `ssh host2` on port 22 must be refused by Tailscale.

## Staging, isolated from live

| | Live | Staging |
|---|---|---|
| Compose project | `example-stack-pipeline` (+ `example-stack-mautic…`) | `example-stack-stg-pipeline` (+ `stg-example-stack-mautic`) |
| Containers, named volumes | live's | prefixed `example-stack-stg-pipeline_` |
| Network | `example-stack-mautic-local_default` | `stg-example-stack-mautic_default` |
| Ports (127.0.0.1) | 58088, 58095 | 58188, 58195 |
| sendgw registry | `/opt/example-stack-pipeline/sendgw` | `/opt/stg-example-stack/sendgw` (own `domains.json`, small `daily_cap`) |
| Cloudflare KV namespace, token | live's | own namespace, staging-only token |
| Mailgun webhook | live's | own webhook + signing key |
| Files on the host | `/opt/example-stack-*` | `/opt/stg-example-stack` |
| Caps | none set | 384 MB / 0.5 CPU per service |
| Backups | yes | no: live's `backup.sh` takes fixed names (`example-stack-mautic-local-*`, `example-stack-pipeline_*` volumes, `/opt/example-stack-*`); staging's names match none of them. Keep them that way. |

`stagedirector-remote` refuses any project listed in `PROTECTED_PROJECTS` (live's), never runs
`down`, and always passes `-p`. **Never run `docker compose down -v` without `-p example-stack-stg-pipeline`.**

## Mail on staging (owner: "test contacts only")

- **Same path as live:** sendgw → Mailgun/Gmail, so a staging test is a real test.
- **Who may receive:** only the company's internal test addresses, the same list live already
  uses: `GATEWAY_CAP_EXEMPT_RECIPIENTS` in `/opt/example-stack-pipeline/.env` (at most 10). Staging's
  `GATEWAY_RECIPIENT_ALLOWLIST` is a copy of it, made at setup (not hard-coded). sendgw parks
  and logs mail to anyone else, and also parks test-labelled subjects sent outside the list.
- **Only test contacts in staging Mautic:** after any copy from live, `scrub-mautic-contacts.sql`
  removes the email and phone of every contact not on the list (contacts tagged `tgt-` stay only if
  their address is on it).
- **Small daily cap:** `STAGING_DAILY_CAP` (default 20) for the internal lane, and staging's own
  `domains.json` caps (guard refuses above 25).
- **Tagged:** `X-Stage: staging` header and `[STAGING] ` subject prefix. **Not in sendgw yet**:
  Example Stack work item `GATEWAY_STAGE_TAG`, needed before staging's first send.
- **Mautic cron off by default** on staging (give it a Compose `profiles: [cron]`).
- `example-stack-staging-mail-guard` runs on the host before every staging deploy. It refuses when the
  allowlist is empty or holds any address not on live's internal list, when staging shares live's
  registry or has high caps, when staging Mautic cron runs, or when staging Mautic has any contact
  outside the allowlist (it prints only the count, never addresses, and points at the scrub SQL).

## Files

| File | Goes to |
|---|---|
| `stagedirector.yml` | Example Stack repo root |
| `stagedirector.sh` | Example Stack `deploy/stagedirector.sh` |
| `docker-compose.staging.yml` | Example Stack `deploy/host2/docker-compose.staging.yml` |
| `staging.env.example` | host2 `/opt/stg-example-stack/.env` (filled, never committed) |
| `example-stack-staging-mail-guard` | host2 `/usr/local/bin/` |
| `scrub-mautic-contacts.sql` | run on staging Mautic after any copy from live |
| `../../kits/ssh-compose/stagedirector-remote` | host2 `/usr/local/bin/` |
| `../../kits/ssh-compose/example.env` | host2 `/etc/stagedirector/example-stack-staging.env` |

## Owner steps (by hand)

1. **host2:** make `/opt/stg-example-stack/{repo,sendgw}` (not under `/opt/example-stack-*`, so live's backup skips it), clone Example Stack into `repo` with a read-only
   GitHub deploy key, copy live's `domains.json` into `sendgw/` and lower every `daily_cap`, fill
   `/opt/stg-example-stack/.env` (copy `GATEWAY_CAP_EXEMPT_RECIPIENTS` from `/opt/example-stack-pipeline/.env` into
   `GATEWAY_RECIPIENT_ALLOWLIST`), install `stagedirector-remote` and the guard, write
   `/etc/stagedirector/example-stack-staging.env`.
2. **Staging Mautic:** a separate `stg-example-stack-mautic` project (not `example-stack-mautic-local`) with its own
   database, cron off, test contacts only; run `scrub-mautic-contacts.sql` after any copy from live.
3. **Keys:** one ed25519 key per stage. On host2, for the deploy user's `authorized_keys`:
   `command="/usr/local/bin/stagedirector-remote example-stack staging",restrict ssh-ed25519 …`
   (and a separate `… example-stack live` line later). Private keys go to GitHub only.
4. **GitHub (Example Stack repo):** environments `stagedirector-staging` / `stagedirector-live`, deployment
   branch `main`. Secrets per environment: `STAGEDIRECTOR_SSH_KEY`, `TS_OAUTH_CLIENT_ID`,
   `TS_OAUTH_SECRET`, `CLOUDFLARE_API_TOKEN` (staging token on staging only); variable
   `STAGEDIRECTOR_KNOWN_HOSTS` (host2's host key line).
5. **Cloudflare:** staging KV namespace, staging Worker/Pages names, staging-only API token;
   staging Mailgun webhook pointing at staging's endpoint.

## Sign-in page in front of staging (Cloudflare Access)

Owner: "Maybe we put a sign-in page in front of it." Setup steps, by hand, in Cloudflare Zero Trust:

1. **DNS:** `staging.webdevsteam.com` → staging's entry point (Cloudflare Tunnel to host2's staging
   Caddy, or a proxied record). Proxy on, so Access applies.
2. **Zero Trust → Access → Applications → Add → Self-hosted:** domain `staging.webdevsteam.com`,
   session 24 h.
3. **Policy "Team":** Allow; Include → emails ending in the company domain (or named people);
   login with One-time PIN or Google.
4. **Bypass only what must stay public**, as separate applications with a Bypass policy: staging's
   Mailgun webhook path, and the unsubscribe/booking paths if you want to test them from a phone
   without signing in.
5. **Smoke tests:** the workflow sends Basic auth today, not Access headers. Simplest: a bypassed
   `/healthz` for `smokeTest`. Later: an Access Service Token in the `stagedirector-staging`
   environment plus a small workflow change to send `CF-Access-Client-Id`/`Secret`.
6. Check in a private window: the sign-in page shows; after sign-in staging loads; the webhook path
   answers without it.

## Still open

- Example Stack code: `GATEWAY_STAGE_TAG` in sendgw (X-Stage header + `[STAGING] ` subject prefix), and a
  cron profile for staging Mautic.
- Smoke tests through Access: bypassed `/healthz` now, or service-token headers later.
