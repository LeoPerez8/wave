#!/usr/bin/env bash
# Picks the version this week's promotion takes to main (docs/spec.md, Promotion). Writes
# `version=v<x.y.z>-ti` to $GITHUB_OUTPUT, or nothing when no version is due, and ends well then.
# weekly-promotion.ts decides which releases are due; the version is the newest of them whose own
# CI takes the weekly mark, since the tag's run uses that commit's workflows. Every such release
# also has its update's date, which came in before the mark. A release delivered in fast mode went
# out before its gate, so it waits until that gate, a dispatched run on main, has passed.
#   scripts/ci/weekly-promotion.sh
# Run from a checkout of the repo with its tags. Env: GH_TOKEN, GITHUB_REPOSITORY,
# SKIP_PROMOTION_ON (the Tuesday to skip). Needs node and main's history.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
mkdir "$tmp/records"
trap 'rm -rf "$tmp"' EXIT
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"

git tag --list 'v*' > "$tmp/tags.txt"
gh api "repos/${GITHUB_REPOSITORY:?}/releases?per_page=100" --paginate \
  --jq '.[] | select(.draft | not) | {tagName: .tag_name, publishedAt: .published_at, assets: [.assets[] | {name, createdAt: .created_at}]} | @json' \
  > "$tmp/releases.txt"
if ! node "$here/weekly-promotion.ts" "$tmp/tags.txt" "$tmp/releases.txt" \
  > "$tmp/due.txt" 2> "$tmp/reason.txt"; then
  cat "$tmp/reason.txt" >&2
  exit 1
fi
tee -a "$summary" < "$tmp/reason.txt"

# Whether the gate after a fast delivery passed. The first one that ran on the release or on a later
# commit is its own; a cancelled one never ran, as a newer one took its place.
gate_passed() {
  local commit head conclusion verdict=none
  commit="$(git rev-parse "$1^{commit}")"
  # Newest first.
  if ! gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?event=workflow_dispatch&branch=main&per_page=100" \
    --paginate --jq '.workflow_runs[] | "\(.head_sha) \(.conclusion // "running")"' > "$tmp/gates.txt"; then
    echo "::error::GitHub didn't list the gate's runs, so $1 can't be promoted." >&2
    exit 1
  fi
  while read -r head conclusion; do
    if [ "$conclusion" != cancelled ] && git merge-base --is-ancestor "$commit" "$head"; then
      verdict="$conclusion"
    fi
  done < "$tmp/gates.txt"
  echo "$1 was delivered before its gate, which says: $verdict." | tee -a "$summary"
  [ "$verdict" = success ]
}

while read -r tag; do
  workflow="$(git show "$tag^{commit}:.github/workflows/ci.yml")"
  if grep -q '^      weekly_run:' <<< "$workflow"; then
    record="wave-${tag#v}.provenance.json"
    gh release download "$tag" --repo "$GITHUB_REPOSITORY" --pattern "$record" --dir "$tmp/records"
    fast="$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).fast === true' "$tmp/records/$record")"
    if [ "$fast" = true ] && ! gate_passed "$tag"; then continue; fi
    echo "This week's promotion takes $tag." | tee -a "$summary"
    echo "version=$tag" >> "${GITHUB_OUTPUT:-/dev/null}"
    exit 0
  fi
  echo "$tag predates the weekly promotion, so it can't go out by itself." | tee -a "$summary"
done < "$tmp/due.txt"
echo "Nothing to promote." | tee -a "$summary"
