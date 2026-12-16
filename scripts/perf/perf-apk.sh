#!/usr/bin/env bash
# A perf build of this checkout in about 2 minutes, without Gradle (#2258): its JS bundle, built
# with EXPO_PUBLIC_WAVE_PERF=1 (docs/performance/README.md › Building a perf build), swapped into
# a kept x86_64 APK whose native code matches this checkout's (emulator-checks.md › A JS-only
# repack), then aligned and signed with the kept APK's debug key so it installs over it.
#   scripts/perf/perf-apk.sh <kept.apk> <out.apk>
# Run from the checkout's root, after its install. WAVE_PERF_KEYSTORE names the keystore
# (default: apps/mobile/android/app/debug.keystore, prebuild's, password "android").
set -euo pipefail

kept="$(realpath "$1")"
output="$(realpath -m "$2")"
root="$(git rev-parse --show-toplevel)"
app="$root/apps/mobile"
keystore="$(realpath "${WAVE_PERF_KEYSTORE:-$app/android/app/debug.keystore}")"
sdk="${ANDROID_HOME:-${LOCALAPPDATA:-$HOME}/Android/Sdk}"
tools="$(ls -d "$sdk"/build-tools/* | sort -V | tail -n 1)"
apksigner="$tools/apksigner"
[ -e "$apksigner" ] || apksigner="$tools/apksigner.bat"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/assets" "$work/res"
commit="$(git rev-parse --short HEAD)"

cd "$app"
cli="$(node --print "require.resolve('@expo/cli', { paths: [require.resolve('expo/package.json')] })")"
entry="$(node -e "require('expo/scripts/resolveAppEntry')" "$app" android absolute)"
hermes="$(dirname "$(node --print "require.resolve('hermes-compiler/package.json', { paths: [require.resolve('react-native/package.json')] })")")"
case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*) hermesc="$hermes/hermesc/win64-bin/hermesc.exe" ;;
  *) hermesc="$hermes/hermesc/linux64-bin/hermesc" ;;
esac
bundle="$work/assets/index.android.bundle"
EXPO_PUBLIC_WAVE_PERF=1 EXPO_PUBLIC_WAVE_COMMIT="$commit" node "$cli" export:embed \
  --platform android --dev false --entry-file "$entry" --bundle-output "$bundle" \
  --assets-dest "$work/res" --minify false
"$hermesc" -w -emit-binary -O -max-diagnostic-width=80 -out "$bundle.hbc" "$bundle"
mv "$bundle.hbc" "$bundle"

# Stored uncompressed, as Gradle stores it, so Hermes can map it.
cp "$kept" "$work/unsigned.apk"
(cd "$work" && jar u0Mf unsigned.apk assets/index.android.bundle)
"$tools/zipalign" -p -f 4 "$work/unsigned.apk" "$work/aligned.apk"
"$apksigner" sign --ks "$keystore" --ks-pass pass:android --out "$output" "$work/aligned.apk"
echo "Perf build of $commit: $output"
