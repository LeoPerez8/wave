#!/usr/bin/env bash
# Temporary CI acceptance probe, removed before #193 is merged.
set -euo pipefail
proof="$RUNNER_TEMP/install-proof"
mkdir -p "$proof"/{full,repack,old}
gh run download "${FULL_RUN_ID:?}" --name "wave-${FULL_SHA:0:7}.apk" --dir "$proof/full"
gh run download "$GITHUB_RUN_ID" --name "wave-${HEAD_SHA:0:7}.apk" --dir "$proof/repack"
gh release download latest --pattern wave-latest.apk --dir "$proof/old"
full="$(find "$proof/full" -name '*.apk' -print -quit)"
repack="$(find "$proof/repack" -name '*.apk' -print -quit)"
old="$proof/old/wave-latest.apk"
python3 - "$full" "$repack" <<'PY'
import hashlib, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as full, zipfile.ZipFile(sys.argv[2]) as repack:
    ignored = lambda name: name.startswith('META-INF/') or name == 'assets/index.android.bundle'
    native = [name for name in full.namelist() if not ignored(name)]
    assert set(native) == {name for name in repack.namelist() if not ignored(name)}
    for name in native:
        assert full.read(name) == repack.read(name), name
    bundle = repack.read('assets/index.android.bundle')
    assert b'Settings (repack proof)' in bundle
    assert bundle != full.read('assets/index.android.bundle')
    print(f'{len(native)} native APK entries are byte-identical; only the new JS bundle/signature changed.')
    print('Repack HBC SHA-256:', hashlib.sha256(bundle).hexdigest())
PY

sdk="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"
"$sdk/cmdline-tools/latest/bin/sdkmanager" 'system-images;android-31;google_apis;x86_64' > "$proof/sdk-install.log" 2>&1
echo no | "$sdk/cmdline-tools/latest/bin/avdmanager" create avd --force --name wave-proof \
  --package 'system-images;android-31;google_apis;x86_64' --device pixel_5
sudo chmod 666 /dev/kvm
"$sdk/emulator/emulator" -avd wave-proof -no-window -no-audio -no-boot-anim -no-snapshot \
  -gpu swiftshader_indirect -camera-back none -camera-front none -no-metrics > "$proof/emulator.log" 2>&1 &
emulator_pid=$!
finish() {
  adb logcat -d > "$proof/logcat.txt" 2>&1 || true
  adb shell dumpsys package dev.leoperez.wave > "$proof/package.txt" 2>&1 || true
  kill "$emulator_pid" || true
}
trap finish EXIT
timeout 300 adb wait-for-device
for attempt in $(seq 1 60); do
  if [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; then break; fi
  sleep 5
done
test "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1
adb shell getprop ro.product.cpu.abilist | tee "$proof/abis.txt"
grep -q arm64-v8a "$proof/abis.txt"
adb shell input keyevent 82
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0

adb install --no-incremental "$old"
installed="$(adb shell dumpsys package dev.leoperez.wave | grep firstInstallTime | tr -d '\r')"
echo "Old main installed: $installed"
adb install -r --no-incremental "$full"
test "$installed" = "$(adb shell dumpsys package dev.leoperez.wave | grep firstInstallTime | tr -d '\r')"
echo 'Old main to full 0.5 installed without uninstall.'
adb install -r --no-incremental "$repack"
test "$installed" = "$(adb shell dumpsys package dev.leoperez.wave | grep firstInstallTime | tr -d '\r')"
echo 'Full to repack installed without uninstall.'
adb shell appops set dev.leoperez.wave MANAGE_EXTERNAL_STORAGE allow
adb shell pm grant dev.leoperez.wave android.permission.READ_EXTERNAL_STORAGE || true
adb shell am start -W -a android.intent.action.VIEW -d wave://settings dev.leoperez.wave
for attempt in $(seq 1 24); do
  adb shell uiautomator dump /sdcard/window.xml > "$proof/uiautomator.log" 2>&1 || true
  adb pull /sdcard/window.xml "$proof/ui.xml" > /dev/null 2>&1 || true
  if grep -q 'Settings (repack proof)' "$proof/ui.xml" 2>/dev/null; then break; fi
  sleep 5
done
adb exec-out screencap -p > "$proof/settings.png"
grep -q 'Settings (repack proof)' "$proof/ui.xml"
echo 'Running app displays the TSX-only Settings (repack proof) change.'
