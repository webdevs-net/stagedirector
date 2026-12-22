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
# That last part is why packs are not optional for a deploy. A staging site whose
# teachers silently cannot quote looks completely fine, so "no packs" is a refusal here,
# not a quiet success.
#
# Owner, 2026-12-21: STAGING SHARES LIVE'S PACKS DIRECTORY. It is mounted read-only from
# /srv/projects/holmes-gpt/packs, so staging serves exactly the corpus live serves.
#
# That makes this script READ-ONLY with respect to packs, and the reason is not style.
# If a staging deploy could write to the shared directory, a staging deploy would be
# changing what the live site quotes — a change to live made by a staging run, which is
# the one thing "staging first" exists to prevent. So there is no fetch here, no install
# and no rollback of packs. The corpus belongs to live, and only a live deploy (not
# wired yet) or the owner by hand may change it.
#
# The cost of that, accepted with the choice: a new or rebuilt index cannot be read on
# staging before live serves it, because by the time it is in the shared directory live
# is already serving it. See engine/examples/afterword/README.md.
PACKS_SHARED_WITH_LIVE=1
LIVE_DIR="${AFTERWORD_LIVE_DIR:-/srv/projects/holmes-gpt}"

host_packs_dir() { printf '%s\n' "$LIVE_DIR/packs"; }

# Read-only check: never creates, never writes, never deletes.
verify_packs() {
  local dir; dir="$(host_packs_dir)"

  [ -d "$dir" ] || refuse \
    "No packs directory at $dir. Staging shares the live corpus, so that is live's own
directory and this deploy will not create it. Put the indexes there first (the app
repo's holmes-gpt/docs/PACKS.md), or give staging its own directory
(engine/examples/afterword/README.md)." packs-missing

  compgen -G "$dir/*/passages.jsonl" > /dev/null || refuse \
    "No passages.jsonl under $dir. Staging would come up with teachers that cannot quote
anything, which looks fine and is not. Refusing before touching the host." packs-empty

  # Consistency: if this is meant to be the shared arrangement, the directory must not
  # be staging's own. Catches a later edit that moves one of the two without the other.
  if [ "$PACKS_SHARED_WITH_LIVE" = 1 ]; then
    case "$dir" in
      "$(server_dir)"/*) refuse \
        "$dir is under staging's own directory, but this script is set to share the live
corpus (PACKS_SHARED_WITH_LIVE=1). One of the two has moved. Check LIVE_DIR here and the
packs mount in holmes-gpt/docker-compose.staging.yml." packs-misconfigured ;;
    esac
  fi

  say "packs: reading the live corpus at $dir, read-only"
}

# PACKS.md asks that a deploy record the sha256 of every index, so a citation on a page
# can be traced to an exact build of an exact text. With a shared directory it also puts
# in staging's own run log exactly which corpus live was serving at the time.
packs_record() {
  local dir; dir="$(host_packs_dir)" f
  for f in "$dir"/*/passages.jsonl; do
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

  # Packs are live's and read-only here, so this only checks they are there. It writes
  # nothing, which is what keeps a staging deploy from changing what live quotes.
  verify_packs

  # Backup: the previous image ref and the SQLite data. NOT the packs — they belong to
  # live, this deploy cannot change them, and so there is nothing about them for a
  # rollback to put back. Copying live's corpus into a staging backup directory would
  # also quietly scatter it around the host. Printed as soon as it exists.
  local prev backup stamp dir
  prev="$(current_image)"
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  backup="staging-${stamp}"
  dir="$(server_dir)/backups/$backup"
  install -d "$dir"
  printf '%s\n' "${prev:-none}" > "$dir/image"
  # Which corpus this deploy ran against, for the record. A note, not a copy.
  packs_record > "$dir/packs.sha256" || true
  if docker volume inspect "${COMPOSE_PROJECT_STAGING}_holmes-gpt-staging-data" > /dev/null 2>&1; then
    docker run --rm \
      -v "${COMPOSE_PROJECT_STAGING}_holmes-gpt-staging-data:/data:ro" \
      -v "$dir:/out" \
      alpine:3 sh -c 'cd /data && tar czf /out/data.tgz .'
  fi
  printf 'STAGEDIRECTOR_BACKUP=%s\n' "$backup"

  local image="${IMAGE_REPO}:${commit}"
  say "building $image"
  # The packs are not in the build context (holmes-gpt/.dockerignore excludes them), so
  # the image is code only.
  docker build -t "$image" -f holmes-gpt/Dockerfile holmes-gpt

  say "starting"
  AFTERWORD_IMAGE="$image" compose up -d --remove-orphans
  health
  write_state "$commit" "$image"
  say "staging is serving $commit against the live corpus:"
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
  # Packs are not restored: they are live's, this stage never changed them, and a
  # staging rollback must not rewrite what the live site quotes. $dir/packs.sha256
  # records which corpus the backed-up deploy ran against, if that needs checking.
  AFTERWORD_IMAGE="$image" compose up -d
  health
  say "staging rolled back to $image, against the live corpus:"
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
