#!/usr/bin/env bash
# Git Bash on the owner's machine. Run from the lane root through isolation.ts.
set -euo pipefail
: "${1:?Expected an output APK path}"
[[ "${EXPO_PUBLIC_WAVE_PERF:-}" == 1 && ! -e "$1" ]] || {
  echo "Use an isolated perf arm and a new APK path" >&2
  exit 1
}
export JAVA_HOME='C:\tools\jdk-17.0.20.1+1'
export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"
(
  cd apps/mobile
  EXPO_NO_GIT_STATUS=1 pnpm exec expo prebuild --clean --platform android --no-install
  printf 'sdk.dir=%s\ncmake.dir=C:/tools/cmake-3.22.1\n' "$(cygpath -m "$ANDROID_HOME")" > android/local.properties
)
node scripts/perf/labActivity.ts "$(cygpath -m "$BASH")"
cp apps/mobile/android/app/build/outputs/apk/release/app-release.apk "$1"
sha256sum "$1"
