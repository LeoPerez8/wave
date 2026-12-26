#!/usr/bin/env bash
# Dates a full build's embedded update as the ti release the run promotes, in place: Gradle dates
# it by the build, which would hide newer ti updates from the phone (docs/release-provenance.md,
# Update dates). Run it before unsigned-apk.sh, which drops the signature this breaks and aligns
# the APK. A repack dates its own (repack.sh).
#   scripts/ci/date-apk.sh <apk>
# Env: WAVE_UPDATE_DATE.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
apk="$(realpath "$1")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

cd "$work"
unzip -q "$apk" assets/app.manifest
node "$here/update-config.ts" stamp-date "$work"
zip -q -X "$apk" assets/app.manifest
