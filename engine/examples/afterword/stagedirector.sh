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
# The passage packs are NOT in this repo. They are gitignored and come from the private
# repo afterword-ai/new-thought-research. Today the app reads them from
# holmes-gpt/src/lib/server/packs/<teacher>/passages.jsonl and `npm run build` bundles
# them into the SvelteKit output, so they must be present BEFORE `docker build`, not
# just at run time. This function is the one place a deploy gets them.
#
# Not implemented here on purpose: the move out of the repo is being done in another
# session, and the shape of the pack source (a release asset, a tag, a git checkout) is
# theirs to settle. What matters for Stage Director is that this step exists, runs
# before the build, and refuses the deploy (exit 2, nothing touched) when it cannot
# produce packs. Fill in the marked block; change nothing else.
packs_dir() { printf '%s\n' "holmes-gpt/src/lib/server/packs"; }

ensure_packs() {
  local dir; dir="$(packs_dir)"
  # Already in the checkout (e.g. while the move is still in progress): nothing to do.
  if compgen -G "$dir/*/passages.jsonl" > /dev/null; then
    say "packs: found in the checkout"
    return 0
  fi

  [ -n "${AFTERWORD_PACKS_TOKEN:-}" ] || refuse \
    "No passage packs in the checkout and AFTERWORD_PACKS_TOKEN is not set. Add it as a
secret of the stagedirector-staging environment (a fine-grained, read-only token for
afterword-ai/new-thought-research) — see engine/examples/afterword/README.md." packs-missing

  [ -f packs.lock.json ] || refuse \
    "No packs.lock.json at the repo root. A deploy must be able to say exactly which
packs it used; pin them there." packs-unpinned

  # >>> fill in: fetch the packs named by packs.lock.json into "$dir" <<<
  # e.g. gh release download --repo afterword-ai/new-thought-research "$(jq -r .release packs.lock.json)" ...
  refuse "Pack fetch is not implemented yet (deploy/stagedirector.sh, ensure_packs)." packs-unimplemented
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
  ensure_packs

  # Backup first: the previous image ref plus a copy of the SQLite data, so rollback can
  # put both back. Printed as soon as it exists, before anything that can fail after it.
  local prev backup stamp
  prev="$(current_image)"
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  backup="staging-${stamp}"
  install -d "$(server_dir)/backups/$backup"
  printf '%s\n' "${prev:-none}" > "$(server_dir)/backups/$backup/image"
  if docker volume inspect "${COMPOSE_PROJECT_STAGING}_holmes-gpt-staging-data" > /dev/null 2>&1; then
    docker run --rm \
      -v "${COMPOSE_PROJECT_STAGING}_holmes-gpt-staging-data:/data:ro" \
      -v "$(server_dir)/backups/$backup:/out" \
      alpine:3 sh -c 'cd /data && tar czf /out/data.tgz .'
  fi
  printf 'STAGEDIRECTOR_BACKUP=%s\n' "$backup"

  local image="${IMAGE_REPO}:${commit}"
  say "building $image"
  docker build -t "$image" -f holmes-gpt/Dockerfile holmes-gpt

  say "starting"
  AFTERWORD_IMAGE="$image" compose up -d --remove-orphans
  health
  write_state "$commit" "$image"
  say "staging is serving $commit"
}

do_rollback() {
  local backup="${1:?backup id}"
  preflight_staging
  local dir; dir="$(server_dir)/backups/$backup"
  [ -d "$dir" ] || refuse "no such backup: $backup" no-backup
  local image; image="$(cat "$dir/image")"
  [ "$image" != "none" ] || refuse "nothing was running before that deploy; stop staging by hand if you want it down." nothing-to-restore
  if [ -f "$dir/data.tgz" ]; then
    AFTERWORD_IMAGE="$image" compose stop
    docker run --rm \
      -v "${COMPOSE_PROJECT_STAGING}_holmes-gpt-staging-data:/data" \
      -v "$dir:/in:ro" \
      alpine:3 sh -c 'cd /data && rm -rf ./* && tar xzf /in/data.tgz'
  fi
  AFTERWORD_IMAGE="$image" compose up -d
  health
  say "staging rolled back to $image"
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
