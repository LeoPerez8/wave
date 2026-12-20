#!/usr/bin/env bash
# Merges a ticket branch into an integration branch inside the lane that has the integration
# branch checked out, typechecks the packages the merge touched and pushes, so a clean merge
# needs no agent. Merges into one lane wait for each other.
#   scripts/merge-ticket.sh <ticket-branch> <integration-branch> "<merge message>"
# The ticket is its local branch, or origin's copy when that one is newer or the only one.
# Exit codes: 0 pushed; 2 conflict, merge aborted, so an agent merges by hand; 1 install or
# typecheck failed, or the push lost a race; 64 usage, or the integration lane isn't ready.
# On 1 and 2 the lane is back where it was and nothing was pushed.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  sed -n 5p "$0" >&2
  exit 64
fi
ticket="$1"
integration="$2"
message="$3"
here="$(cd "$(dirname "$0")" && pwd)"

lane="$(git worktree list --porcelain | awk -v ref="branch refs/heads/$integration" \
  '/^worktree /{path=substr($0, 10)} $0==ref{print path}')"
if [ -z "$lane" ]; then
  echo "No lane has $integration checked out; run scripts/lane.sh take $integration first." >&2
  exit 64
fi
cd "$lane"
# One merge at a time per lane: a second one waits, since a failed first one resets the lane.
git_dir="$(git rev-parse --absolute-git-dir)"
before=""
lock=""
cleanup() {
  local status=$?
  if [ "$status" -ne 0 ] && [ -n "$before" ]; then
    git reset -q --hard "$before"
  fi
  if [ -n "$lock" ]; then rmdir "$lock"; fi
}

if command -v flock >/dev/null; then
  # Hold the worktree's git directory open through rollback. No lock path to remove.
  exec 9<"$git_dir"
  flock -x 9
else
  # Git Bash on Windows has no flock.
  lock="$git_dir/wave-merge.lock"
  until mkdir "$lock" 2>/dev/null; do
    [ -n "${waited:-}" ] || echo "Waiting for the merge already running in $lane ($lock)." >&2
    waited=1
    sleep 2
  done
fi
trap cleanup EXIT
if ! git diff --quiet HEAD; then
  echo "$lane has uncommitted changes; commit or discard them first." >&2
  exit 64
fi

git fetch -q origin "$ticket" 2>/dev/null || true
git fetch -q origin "$integration" 2>/dev/null || true
if git rev-parse -q --verify "refs/remotes/origin/$integration" >/dev/null &&
  ! git merge -q --ff-only "origin/$integration" >/dev/null 2>&1; then
  echo "$integration in $lane has diverged from origin/$integration." >&2
  exit 64
fi

source="refs/heads/$ticket"
if git rev-parse -q --verify "refs/remotes/origin/$ticket" >/dev/null &&
  { ! git rev-parse -q --verify "$source" >/dev/null ||
    git merge-base --is-ancestor "$source" "origin/$ticket"; }; then
  source="origin/$ticket"
fi
commit="$(git rev-parse -q --verify "$source^{commit}")" || {
  echo "$ticket is neither a local branch nor on origin." >&2
  exit 64
}

before="$(git rev-parse HEAD)"
if ! git merge -q --no-ff --no-verify -m "$message" "$commit"; then
  echo "Conflict merging $ticket into $integration:" >&2
  git diff --name-only --diff-filter=U >&2
  git merge --abort 2>/dev/null || git reset -q --hard "$before"
  before=""
  exit 2
fi

"$here/lane.sh" sync "$lane"

# The packages the merge touched and their dependents, by CI's rule (ci/affected-packages.sh); a
# change that can reach every package typechecks them all, with the CI and perf scripts.
if git diff --name-only --no-renames "$before" HEAD | node "$here/ci/changes.ts" |
  grep -qx "allPackages=true"; then
  pnpm -s typecheck
else
  # Each touched workspace package by its folder: pnpm's `...[<commit>]` finds no package in a
  # lane, since it looks for the repository's root as a `.git` folder and a worktree's `.git`
  # is a file, so it typechecked nothing and passed.
  filters=()
  for package in $(git diff --name-only --no-renames "$before" HEAD -- 'apps/*' 'packages/*' |
    grep -v '\.md$' | cut -d/ -f1-2 | sort -u); do
    [ -f "$package/package.json" ] && filters+=(--filter "...{./$package}")
  done
  if [ "${#filters[@]}" -gt 0 ]; then
    pnpm -s "${filters[@]}" run typecheck
  fi
fi

git push -q origin "HEAD:refs/heads/$integration"
echo "$integration is at $(git rev-parse HEAD)"
