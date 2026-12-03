#!/usr/bin/env bash
# Prints, as one line of JSON, the notes in each language of the versions a release cut from
# <ref> (default HEAD) goes out after whose notes never reached the update service, as
# skipped-releases.ts picks them: the tags whose GitHub Release holds no APK, or that have none,
# and those that published after the service began keeping notes but that its /v1/notes doesn't
# list (their run found no PR: GitHub's search lagged the merge). Unreachable, the service
# counts for nothing and only the first are owed. Each is
# { version, date, notes }, oldest first: its notes as patch-notes.sh builds them from that tag,
# dated by its tag's commit. Prints [] when there are none. publish-notes.ts publishes the ones
# the update service lacks; a version that lists no phone PR (the desktop released it alone)
# publishes nothing.
# Needs the whole history and its tags (actions/checkout with fetch-depth: 0).
#   scripts/ci/earlier-notes.sh [<ref>]
# Env: GH_TOKEN, GITHUB_REPOSITORY, IS_TI, WAVE_UPDATES_URL (optional: the update service's
# origin, the one in apps/mobile/app.config.ts by default).
set -euo pipefail

here="$(dirname "$0")"
head="${1:-HEAD}"
repo="${GITHUB_REPOSITORY:?}"
updates="${WAVE_UPDATES_URL:-https://wave-updates.leonardolp2424.workers.dev}"
channel=main
if [ "${IS_TI:-false}" = "true" ]; then channel=ti; fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

gh api "repos/$repo/releases?per_page=100" --paginate \
  --jq '.[] | select(.draft | not) | {tagName: .tag_name, assets: [.assets[].name]} | @json' \
  > "$tmp/published.txt"
noted=()
if curl -fsS --max-time 30 --retry 2 "$updates/v1/notes?channel=$channel&from=0.0.0" \
  -o "$tmp/noted.json"; then
  noted=(--noted "$tmp/noted.json")
else
  echo "::warning::The update service didn't list its notes; only versions that never published get theirs." >&2
fi
mapfile -t own < <(git tag --points-at "$head" --list 'v*')
mapfile -t skipped < <(git tag --merged "$head" --list 'v*' |
  node "$here/skipped-releases.ts" ${noted[@]+"${noted[@]}"} "$channel" "$tmp/published.txt" \
    ${own[@]+"${own[@]}"})

entries=()
for tag in ${skipped[@]+"${skipped[@]}"}; do
  since="$("$here/previous-tag.sh" "$tag" "$channel")"
  [ -n "$since" ] || continue
  notes="$tmp/${tag}.json"
  # The phone's notes alone: the desktop's are the release's own.
  PATCH_NOTES_SINCE="$since" LOCALIZED_NOTES_FILE="$notes" DESKTOP_NOTES_FILE= \
    DESKTOP_RELEASE_NOTES_FILE= "$here/patch-notes.sh" "$tag" > /dev/null
  [ -s "$notes" ] || continue
  entries+=("${tag#v}" "$(git log -1 --format=%cI "$tag")" "$notes")
  echo "Notes of ${tag#v}, which the update service may lack, from $since." >&2
done
node "$here/skipped-releases.ts" --entries ${entries[@]+"${entries[@]}"}
