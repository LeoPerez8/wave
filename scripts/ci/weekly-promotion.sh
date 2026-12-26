#!/usr/bin/env bash
# Picks the version this week's promotion takes to main (docs/spec.md, Promotion). Writes
# `version=v<x.y.z>-ti` to $GITHUB_OUTPUT, or nothing when no version is due, and ends well then.
# weekly-promotion.ts decides which releases are due; the version is the newest of them whose own
# CI takes the weekly mark, since the tag's run uses that commit's workflows. Every such release
# also has its update's date, which came in before the mark.
#   scripts/ci/weekly-promotion.sh
# Run from a checkout of the repo with its tags. Env: GH_TOKEN, GITHUB_REPOSITORY,
# SKIP_PROMOTION_ON (the Tuesday to skip). Needs node.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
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

while read -r tag; do
  workflow="$(git show "$tag^{commit}:.github/workflows/ci.yml")"
  if grep -q '^      weekly_run:' <<< "$workflow"; then
    echo "This week's promotion takes $tag." | tee -a "$summary"
    echo "version=$tag" >> "${GITHUB_OUTPUT:-/dev/null}"
    exit 0
  fi
  echo "$tag predates the weekly promotion, so it can't go out by itself." | tee -a "$summary"
done < "$tmp/due.txt"
echo "Nothing to promote." | tee -a "$summary"
