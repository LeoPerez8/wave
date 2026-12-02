#!/usr/bin/env bash
# Prints the PRs that may be merged in <since>..<head>, one MergedPr JSON per line
# (scripts/ci/patch-notes.ts): every PR merged on or after the range's oldest commit.
# patch-notes.ts keeps the ones whose merge commit is in the range, for the patch notes and
# for the version bump's size (next-version.ts). Needs the range's history.
#   scripts/ci/merged-prs.sh <since> <head>
# Env: GH_TOKEN, GITHUB_REPOSITORY.
set -euo pipefail

here="$(dirname "$0")"
since="${1:?}"
head="${2:?}"
repo="${GITHUB_REPOSITORY:?}"

# Every PR merged into the range is merged on or after its oldest commit, so the search
# starts there (a day early, for time zones).
oldest="$(git log --format=%cs "$since..$head" | sort | head -n 1)"
[ -n "$oldest" ] || exit 0
from="$(date -u -d "$oldest -1 day" +%F)"

# What a MergedPr is made of, asked of a PullRequest node and shaped by jq.
fields='
  number title url body headRefName baseRefName
  mergeCommit { oid }
  files(first: 100) { totalCount nodes { path } }
  closingIssuesReferences(first: 25) { nodes { number } }'
shape='{
  number, title, url, body,
  branch: .headRefName,
  base: .baseRefName,
  mergeCommit: .mergeCommit.oid,
  files: (if .files.totalCount > (.files.nodes | length) then null else [.files.nodes[].path] end),
  issues: [.closingIssuesReferences.nodes[].number]
}'

# A PR with more files than the query lists comes with files null; merged-prs.ts asks GitHub's
# REST API for them all, to tell a desktop PR (patch-notes.ts).
complete_files() { node "$here/merged-prs.ts" --complete-files "$repo"; }

found="$(gh api graphql --paginate -f q="repo:$repo is:pr is:merged merged:>=$from" -f query="
  query(\$q: String!, \$endCursor: String) {
    search(query: \$q, type: ISSUE, first: 50, after: \$endCursor) {
      pageInfo { hasNextPage endCursor }
      nodes { ... on PullRequest { $fields } }
    }
  }" --jq ".data.search.nodes[] | $shape")"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
if [ -n "$found" ]; then printf '%s\n' "$found" > "$tmp/found.jsonl"; else : > "$tmp/found.jsonl"; fi
complete_files < "$tmp/found.jsonl"

# The search can lag a minute or more behind a merge, so it may not have the PR this push
# merged yet. Every PR merged into <head>'s branch lands on its first-parent line: for each of
# those commits the search's PRs don't account for, ask GitHub for the PR by its number, which
# isn't indexed. The number comes from the merge commit's own subject ("Merge pull request #N
# from ..."), and from GitHub's commit-to-PR links (commits/<sha>/pulls), which can lag a merge
# too (release 1.3.3-ti went out with no notes when both did). Version bumps and direct pushes
# have none.
git log --first-parent --format='%H%x09%s' "$since..$head" > "$tmp/first-parent.txt"
node "$here/merged-prs.ts" "$tmp/first-parent.txt" < "$tmp/found.jsonl" > "$tmp/unclaimed.txt"
owner="${repo%%/*}"
name="${repo#*/}"
while IFS=$'\t' read -r sha subject_number; do
  linked="$(gh api "repos/$repo/commits/$sha/pulls" \
    --jq ".[] | select(.merged_at != null and .merge_commit_sha == \"$sha\") | .number" || true)"
  numbers="$(printf '%s\n' $subject_number $linked | sort -un)"
  if [ -z "$numbers" ]; then
    if [ "$(git rev-list --parents -n 1 "$sha" | wc -w)" -gt 2 ]; then
      echo "::warning::Couldn't find the PR merge commit ${sha:0:7} merged; the patch notes may miss it." >&2
    fi
    continue
  fi
  for number in $numbers; do
    # A PR GitHub hasn't given its merge commit yet is taken as merged by this one.
    pr="$(gh api graphql -f owner="$owner" -f name="$name" -F number="$number" -f query="
      query(\$owner: String!, \$name: String!, \$number: Int!) {
        repository(owner: \$owner, name: \$name) { pullRequest(number: \$number) { merged $fields } }
      }" --jq ".data.repository.pullRequest
        | select(.merged and (.mergeCommit == null or .mergeCommit.oid == \"$sha\"))
        | .mergeCommit = {oid: \"$sha\"} | $shape")" || pr=""
    if [ -z "$pr" ]; then
      echo "::warning::#$number doesn't say ${sha:0:7} merged it; it stays out of the patch notes." >&2
      continue
    fi
    echo "::notice::GitHub's search doesn't list #$number yet; asked for it by its merge commit ${sha:0:7}." >&2
    printf '%s\n' "$pr" | complete_files
  done
done < "$tmp/unclaimed.txt"
