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

# Formats only what the PR changed, unless the change can reformat other files. Static checks
# still run the full format check on the integrated tree.
format() {
  local fmt base file
  local -a cmd files=()
  # The same command as `pnpm fmt`, on the changed files instead of `.`.
  fmt="$(node -p 'require("./package.json").scripts?.fmt ?? ""')"
  if [[ "$fmt" != *" ." ]] || [ -z "${BASE_SHA:-}" ] || ! base="$(merge_base)" ||
    ! git diff --no-renames --name-only -z "$base" HEAD > "$patch.paths"; then
    pnpm fmt
    return
  fi
  read -ra cmd <<< "${fmt% .}"
  while IFS= read -r -d '' file; do
    case "$file" in
      # Formatter inputs: its version, config, plugins and ignore lists.
      package.json | */package.json | pnpm-lock.yaml | *prettier* | .editorconfig | \
        */.editorconfig | .gitignore | */.gitignore) pnpm fmt; return ;;
    esac
    if [ -f "$file" ]; then files+=("./$file"); fi
  done < "$patch.paths"
  # Past this many files, formatting them one by one saves little over the whole repo.
  local -r most_files=100
  if [ "${#files[@]}" -gt "$most_files" ]; then
    pnpm fmt
  elif [ "${#files[@]}" -gt 0 ]; then
    # `.` skips files prettier can't parse; --ignore-unknown does the same for named files.
    pnpm exec "${cmd[@]}" --ignore-unknown "${files[@]}"
  fi
}

# Where the PR branched from its base, so the base's own later changes stay out of the list.
# The checkout is shallow: deepen both histories a little at a time until they meet.
merge_base() {
  local -r head="$(git rev-parse HEAD)" step=100
  git cat-file -e "$BASE_SHA^{commit}" 2> /dev/null ||
    git fetch -q --no-tags --depth="$step" origin "$BASE_SHA" || return 1
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if git merge-base "$BASE_SHA" HEAD 2> /dev/null; then return 0; fi
    [ "$(git rev-parse --is-shallow-repository)" = true ] || return 1
    git fetch -q --no-tags --deepen="$step" origin "$BASE_SHA" "$head" || return 1
  done
  return 1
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
