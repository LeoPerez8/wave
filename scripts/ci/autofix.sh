#!/usr/bin/env bash
# PR-only, the half of the autofix that runs the PR's code: brings the lockfile up to date and
# applies formatting, then writes the result as a patch. Its job has a read-only token; the
# Apply autofix job (scripts/ci/apply-autofix.sh) commits the patch only if it holds nothing but
# a lockfile update and formatting. Agent sessions working on this repo can't reach the npm
# registry, so CI is where the lockfile gets resolved.
#   BASE_SHA=<PR base> scripts/ci/autofix.sh <patch file>
# Writes `patch=true` to $GITHUB_OUTPUT when there's something to commit.
set -euo pipefail

patch="${1:?Usage: scripts/ci/autofix.sh <patch file>}"

pnpm install --no-frozen-lockfile

# Changes to source files alone cannot change how other files are formatted.
# Compare to the pinned base, including deleted formatter inputs. Static checks
# still run the full format check on the integrated tree.
format() {
  local file
  local -a files=()
  if [ -z "${BASE_SHA:-}" ] ||
    ! (git cat-file -e "$BASE_SHA^{commit}" 2>/dev/null || git fetch -q --no-tags --depth=1 origin "$BASE_SHA") ||
    ! git diff --no-renames --name-only -z "$BASE_SHA" HEAD > "$patch.paths"; then
    pnpm fmt
    return
  fi
  while IFS= read -r -d '' file; do
    case "$file" in
      *prettier*.ts) pnpm fmt; return ;;
      *.ts | *.tsx | *.md) ;;
      *) pnpm fmt; return ;;
    esac
    if [ -f "$file" ]; then files+=("./$file"); fi
  done < "$patch.paths"
  if [ "${#files[@]}" -gt 100 ]; then
    pnpm fmt
  elif [ "${#files[@]}" -gt 0 ]; then
    pnpm exec prettier --write "${files[@]}"
  fi
}

mkdir -p "$(dirname "$patch")"
format
git add -A
git diff --cached --binary HEAD > "$patch"
if [ -s "$patch" ]; then
  echo "Lockfile/formatting changes for the Apply autofix job:"
  git diff --cached --stat HEAD
  echo "patch=true" >> "${GITHUB_OUTPUT:-/dev/null}"
fi
