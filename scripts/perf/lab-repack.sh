#!/usr/bin/env bash
# JS arms only. isolation.ts checks the native build receipt and application revision.
set -euo pipefail
[[ $# == 3 && "${EXPO_PUBLIC_WAVE_PERF:-}" == 1 && -f "$1" && -f "$2" && ! -e "$3" ]] || {
  echo "Expected a lab build receipt, its APK, and a new output APK" >&2
  exit 1
}
export JAVA_HOME='C:\tools\jdk-17.0.20.1+1'
export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"
tools="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -n 1)"
root="$(cygpath -m "$(pwd -P)")"
mkdir -p perf-results
work="$(cygpath -m "$(cd "$(mktemp -d perf-results/repack.XXXXXXXX)" && pwd -P)")"
[[ "$work" == "$root"/perf-results/repack.???????? ]] || exit 1
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/res"
(
  cd apps/mobile
  cli="$(node --print "require.resolve('@expo/cli', { paths: [require.resolve('expo/package.json')] })")"
  entry="$(node -e "require('expo/scripts/resolveAppEntry')" "$PWD" android absolute)"
  hermes="$(dirname "$(node --print "require.resolve('hermes-compiler/package.json', { paths: [require.resolve('react-native/package.json')] })")")"
  EXPO_NO_GIT_STATUS=1 NODE_ENV=production node "$cli" export:embed --platform android --dev false \
    --entry-file "$entry" --bundle-output "$work/index.android.bundle.js" --assets-dest "$work/res" \
    --max-workers 2 --minify false --reset-cache
  "$hermes/hermesc/win64-bin/hermesc.exe" -w -emit-binary -max-diagnostic-width=80 -O \
    -out "$work/index.android.bundle" "$work/index.android.bundle.js"
)
python - "$2" "$work/index.android.bundle" "$work/unaligned.apk" <<'PY'
import re, sys, zipfile
base, bundle, out = sys.argv[1:]
sig = re.compile(r'^META-INF/([^/]+\.(SF|RSA|DSA|EC)|MANIFEST\.MF)$')
name = 'assets/index.android.bundle'
with zipfile.ZipFile(base) as src, zipfile.ZipFile(out, 'x') as dst:
    if src.namelist().count(name) != 1:
        raise ValueError('Expected exactly one Hermes bundle')
    for info in src.infolist():
        if sig.match(info.filename): continue
        if info.filename == name:
            with open(bundle, 'rb') as js:
                dst.writestr(info, js.read())
        else:
            dst.writestr(info, src.read(info))
PY
"$tools/zipalign" -P 16 -f 4 "$work/unaligned.apk" "$work/aligned.apk"
"$tools/apksigner.bat" sign --ks "$USERPROFILE/.android/debug.keystore" --ks-pass pass:android \
  --key-pass pass:android --out "$3" "$work/aligned.apk"
"$tools/apksigner.bat" verify "$3"
sha256sum "$work/index.android.bundle.js" "$2" "$3"
