#!/usr/bin/env bash
# Copy Afterword's Stage Director files into a checkout of afterword-ai/Ernest-Holmes-AI.
#
#   engine/examples/afterword/apply-to-app-repo.sh ~/Sites/Ernest-Holmes-AI
#
# Copies files and nothing else: it does not stage, commit, push, or touch any branch.
# Review the result and open a pull request yourself. It refuses a target that is not a
# checkout of that repo, and refuses to overwrite a file that is already there.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
target="${1:-}"
[ -n "$target" ] || { echo "usage: $(basename "$0") <path to Ernest-Holmes-AI checkout>" >&2; exit 2; }
[ -d "$target/.git" ] || { echo "$target is not a git checkout" >&2; exit 2; }
[ -d "$target/holmes-gpt" ] || { echo "$target has no holmes-gpt/ — is this Ernest-Holmes-AI?" >&2; exit 2; }

copy() { # <source here> <path in the app repo>
  local src="$here/$1" dst="$target/$2"
  if [ -e "$dst" ]; then
    echo "skip (already there): $2"
    return 0
  fi
  install -d "$(dirname "$dst")"
  cp "$src" "$dst"
  echo "wrote: $2"
}

copy stagedirector.yml            stagedirector.yml
copy workflow-stagedirector.yml   .github/workflows/stagedirector.yml
copy stagedirector.sh             deploy/stagedirector.sh
copy docker-compose.staging.yml   holmes-gpt/docker-compose.staging.yml
copy CODEOWNERS.example           .github/CODEOWNERS
chmod +x "$target/deploy/stagedirector.sh" 2>/dev/null || true

cat <<'NOTE'

Not done for you, on purpose:
  - .github/CODEOWNERS still says @<owner-github-login>. Fill it in.
  - staging has no url: or smokeTest: until the staging hostname is decided.
  - the pack fetch in deploy/stagedirector.sh is a marked, unimplemented block.
  - nothing was staged, committed or pushed.
NOTE
