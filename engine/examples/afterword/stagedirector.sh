#!/usr/bin/env bash
# Afterword's deploy command for Stage Director.
# Copy into afterword-ai/Ernest-Holmes-AI as deploy/stagedirector.sh (chmod +x).
#
#   deploy/stagedirector.sh deploy staging
#   deploy/stagedirector.sh rollback staging <backup-id>
#   deploy/stagedirector.sh status --json
#
# Written and shellcheck'd, NOT run. Nothing here has touched kamatera1.
#
# Where it runs: on the self-hosted runner that lives on kamatera1 itself (the same
# machine the app runs on), so there is no SSH and no deploy key anywhere. The runner
# needs the `afterword-staging` label and access to the Docker socket, exactly like the
# existing `[self-hosted, kamatera1, holmes-gpt]` runner that deploys live today.
#
# Contract: engine/contract.md in webdevs-net/stagedirector. In short: exit 0 = done,
# exit 2 = refused before changing anything, anything else = failed and the host may be
# changed (Stage Director then calls rollback with the backup id this printed).
set -euo pipefail

STAGE_DIR_STAGING="${AFTERWORD_STAGING_DIR:-/srv/projects/holmes-gpt-staging}"
COMPOSE_PROJECT_STAGING=holmes-gpt-staging
PORT_STAGING=5545
IMAGE_REPO="${AFTERWORD_STAGING_IMAGE:-afterword-staging}"

say() { printf '%s\n' "$*"; }
refuse() { printf 'STAGEDIRECTOR_REFUSED=%s\n' "${2:-rule}" >&2; printf '%s\n' "$1" >&2; exit 2; }

# ---------------------------------------------------------------- packs
# The passage packs are NOT in this repo and NOT in the image: holmes-gpt/.dockerignore
# excludes them. The app reads $PACKS_DIR/<teacher>/passages.jsonl from disk at run time
# and starts fine without them — a teacher with no index answers in their idiom and
# quotes nothing, and the boot log says so (the app repo's holmes-gpt/docs/PACKS.md).
#
# That last part is exactly why this is not optional for a deploy. A staging site whose
# teachers silently cannot quote looks completely fine, so "no packs" must be a refusal,
# not a quiet success.
#
# Two steps, kept apart on purpose:
#   stage_packs    fetches into a scratch directory. Everything that can fail belongs
#                  here, because nothing on the host has changed yet, so failing is a
#                  clean exit 2.
#   install_packs  moves the scratch directory into place, after the backup. Short, and
#                  the only part that writes to the mounted directory.
#
# Not implemented here on purpose: how packs reach a host is undecided and the owner's
# call between a release artifact from the private repo and a checkout on the runner
# (PACKS.md records both). Fill in the marked block; change nothing else.
host_packs_dir() { printf '%s\n' "$(server_dir)/packs"; }

stage_packs() { # <scratch dir>
  local out="$1"
  install -d "$out"

  # Already on the host from an earlier deploy, and this commit pins nothing new:
  # leave them alone. A code-only deploy must not disturb the corpus.
  if [ ! -f packs.lock.json ] && compgen -G "$(host_packs_dir)/*/passages.jsonl" > /dev/null; then
    say "packs: keeping the ones already on the host (this commit pins none)"
    return 1 # 1 = nothing staged, which install_packs reads as "leave the host alone"
  fi

  [ -f packs.lock.json ] || refuse \
    "No packs on the host and no packs.lock.json at the repo root. A deploy must be able
to say exactly which indexes it served; pin them there. See holmes-gpt/docs/PACKS.md." packs-unpinned

  [ -n "${AFTERWORD_PACKS_TOKEN:-}" ] || refuse \
    "packs.lock.json pins indexes but AFTERWORD_PACKS_TOKEN is not set. Add it as a
secret of the stagedirector-staging environment (a fine-grained, read-only token for
afterword-ai/new-thought-research) — see engine/examples/afterword/README.md." packs-missing

  # >>> fill in: fetch the indexes named by packs.lock.json into "$out/<teacher>/passages.jsonl" <<<
  # e.g. gh release download --repo afterword-ai/new-thought-research "$(jq -r .release packs.lock.json)" --dir "$out"
  # Then check each file's sha256 against packs.lock.json and refuse (exit 2) on a mismatch:
  # an index that is not the one pinned must never reach a page that cites it.
  refuse "Pack fetch is not implemented yet (deploy/stagedirector.sh, stage_packs)." packs-unimplemented
}

install_packs() { # <scratch dir>
  local out="$1" dst; dst="$(host_packs_dir)"
  install -d "$dst"
  # Replace whole teacher directories, so a half-written index is never served.
  local teacher
  for teacher in "$out"/*/; do
    [ -d "$teacher" ] || continue
    rm -rf "${dst:?}/$(basename "$teacher")"
    mv "$teacher" "$dst/"
  done
  chmod -R a+rX "$dst"
}

# PACKS.md asks that a deploy record the sha256 of every index, so a citation on a page
# can be traced to an exact build of an exact text. Printed into the run log and kept in
# the state file that `status --json` reads.
packs_record() {
  local dst; dst="$(host_packs_dir)" f
  for f in "$dst"/*/passages.jsonl; do
    [ -f "$f" ] || continue
    printf '%s %s\n' "$(basename "$(dirname "$f")")" "$(sha256sum "$f" | cut -d' ' -f1)"
  done
}

# ---------------------------------------------------------------- staging
server_dir() { printf '%s\n' "$STAGE_DIR_STAGING"; }

compose() {
  docker compose \
    -p "$COMPOSE_PROJECT_STAGING" \
    -f holmes-gpt/docker-compose.staging.yml \
    --project-directory "$(server_dir)" \
    "$@"
}

preflight_staging() {
  local d; d="$(server_dir)"
  [ -d "$d" ] || refuse "$d does not exist on this host. Owner step 1 in engine/examples/afterword/README.md." no-server-dir
  [ -f "$d/.env" ] || refuse "$d/.env is missing (ADMIN_PASSWORD and friends)." no-env
  [ -f "$d/secrets/anthropic_api_key" ] || refuse "$d/secrets/anthropic_api_key is missing." no-secret
  docker info > /dev/null 2>&1 || refuse "This runner cannot reach the Docker daemon." no-docker
  # Never let a staging deploy touch live's Compose project or its external volume.
  case "$COMPOSE_PROJECT_STAGING" in
    holmes-gpt) refuse "Refusing: the staging Compose project name equals live's." live-collision ;;
  esac
}

current_image() {
  docker inspect --format '{{.Config.Image}}' "${COMPOSE_PROJECT_STAGING}-holmes-gpt-1" 2>/dev/null || true
}

health() {
  local n
  for n in $(seq 1 45); do
    : "$n"
    curl -fsS -o /dev/null --max-time 5 "http://127.0.0.1:${PORT_STAGING}/" && return 0
    sleep 2
  done
  curl -fsS -o /dev/null --max-time 10 "http://127.0.0.1:${PORT_STAGING}/"
}

write_state() {
  local commit="$1"
  install -d "$(server_dir)"
  printf '{"stageId":"staging","commit":"%s","deployedAt":"%s","deployedBy":"%s","image":"%s"}\n' \
    "$commit" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${STAGEDIRECTOR_REQUESTED_BY:-unknown}" "$2" \
    > "$(server_dir)/stagedirector-state.json"
}

do_deploy() {
  [ "${STAGEDIRECTOR_STAGE:-}" = "staging" ] || refuse "stage mismatch: this command is for staging." stage-mismatch
  local commit="${STAGEDIRECTOR_COMMIT:?no STAGEDIRECTOR_COMMIT}"
  preflight_staging

  # Fetch the packs first, into scratch. Nothing on the host has changed yet, so every
  # way this can fail is a clean refusal.
  local scratch staged=0
  scratch="$(mktemp -d)"
  trap 'rm -rf "$scratch"' EXIT
  if stage_packs "$scratch"; then staged=1; fi

  # Backup: the previous image ref, the SQLite data, and the corpus that was being
  # served. All three, because code and corpus move independently here — a rollback that
  # restored the old build but left a new index in place would be serving a pairing that
  # was never deployed. Printed as soon as it exists.
  local prev backup stamp dir
  prev="$(current_image)"
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  backup="staging-${stamp}"
  dir="$(server_dir)/backups/$backup"
  install -d "$dir"
  printf '%s\n' "${prev:-none}" > "$dir/image"
  if docker volume inspect "${COMPOSE_PROJECT_STAGING}_holmes-gpt-staging-data" > /dev/null 2>&1; then
    docker run --rm \
      -v "${COMPOSE_PROJECT_STAGING}_holmes-gpt-staging-data:/data:ro" \
      -v "$dir:/out" \
      alpine:3 sh -c 'cd /data && tar czf /out/data.tgz .'
  fi
  if [ -d "$(host_packs_dir)" ]; then
    tar czf "$dir/packs.tgz" -C "$(host_packs_dir)" .
  fi
  printf 'STAGEDIRECTOR_BACKUP=%s\n' "$backup"

  local image="${IMAGE_REPO}:${commit}"
  say "building $image"
  # The packs are not in the build context (holmes-gpt/.dockerignore excludes them), so
  # the image is code only and this does not depend on the fetch above.
  docker build -t "$image" -f holmes-gpt/Dockerfile holmes-gpt

  # Into place only now, just before the container that mounts it starts.
  [ "$staged" = 1 ] && install_packs "$scratch"

  say "starting"
  AFTERWORD_IMAGE="$image" compose up -d --remove-orphans
  health
  write_state "$commit" "$image"
  say "staging is serving $commit with:"
  packs_record | sed 's/^/  /'
}

do_rollback() {
  local backup="${1:?backup id}"
  preflight_staging
  local dir; dir="$(server_dir)/backups/$backup"
  [ -d "$dir" ] || refuse "no such backup: $backup" no-backup
  local image; image="$(cat "$dir/image")"
  [ "$image" != "none" ] || refuse "nothing was running before that deploy; stop staging by hand if you want it down." nothing-to-restore
  AFTERWORD_IMAGE="$image" compose stop
  if [ -f "$dir/data.tgz" ]; then
    docker run --rm \
      -v "${COMPOSE_PROJECT_STAGING}_holmes-gpt-staging-data:/data" \
      -v "$dir:/in:ro" \
      alpine:3 sh -c 'cd /data && rm -rf ./* && tar xzf /in/data.tgz'
  fi
  # The corpus goes back with the code, so staging serves the pairing it served before.
  if [ -f "$dir/packs.tgz" ]; then
    local packs; packs="$(host_packs_dir)"
    rm -rf "${packs:?}"
    install -d "$packs"
    tar xzf "$dir/packs.tgz" -C "$packs"
    chmod -R a+rX "$packs"
  fi
  AFTERWORD_IMAGE="$image" compose up -d
  health
  say "staging rolled back to $image with:"
  packs_record | sed 's/^/  /'
}

do_status() {
  local f; f="$(server_dir)/stagedirector-state.json"
  local commit=null deployedAt=null deployedBy=null
  if [ -f "$f" ]; then
    commit="$(jq -c .commit "$f")"
    deployedAt="$(jq -c .deployedAt "$f")"
    deployedBy="$(jq -c .deployedBy "$f")"
  fi
  # live is not driven by Stage Director yet, so its commit is unknown by design.
  printf '[{"stageId":"staging","commit":%s,"deployedAt":%s,"deployedBy":%s,"behindBy":0,"outOfSync":[],"pinned":false},' \
    "$commit" "$deployedAt" "$deployedBy"
  printf '{"stageId":"live","commit":null,"deployedAt":null,"deployedBy":null,"behindBy":0,"outOfSync":[],"pinned":false}]\n'
}

case "${1:-}" in
  deploy)
    case "${2:-}" in
      staging) do_deploy ;;
      live) refuse "The live stage is not wired to Stage Director. Live is still updated by .github/workflows/docker-build-push.yml. See engine/examples/afterword/README.md, 'Turning live on later'." live-not-wired ;;
      *) refuse "usage: deploy/stagedirector.sh deploy staging" usage ;;
    esac ;;
  rollback)
    case "${2:-}" in
      staging) do_rollback "${3:-}" ;;
      *) refuse "rollback is only wired for staging." live-not-wired ;;
    esac ;;
  status) do_status ;;
  *)
    printf 'usage: deploy/stagedirector.sh deploy staging | rollback staging <id> | status --json\n' >&2
    exit 2 ;;
esac
