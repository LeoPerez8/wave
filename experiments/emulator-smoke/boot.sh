#!/usr/bin/env bash
# Boots a disposable emulator on a hosted Linux runner (#2598).
#   boot.sh <system image package> <results dir>
set -euo pipefail
image="$1"
out="$2"
mkdir -p "$out"
tools="$ANDROID_HOME/cmdline-tools/latest/bin"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
echo "$ANDROID_HOME/platform-tools" >> "$GITHUB_PATH"
note() { echo "$1=$2" | tee -a "$out/boot.txt"; }

echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules > /dev/null
sudo udevadm control --reload-rules
sudo udevadm trigger --name-match=kvm

start=$SECONDS
(yes || true) | "$tools/sdkmanager" --licenses > /dev/null 2>&1 || true
"$tools/sdkmanager" --install emulator platform-tools "$image" > "$out/sdkmanager.txt" 2>&1 || {
  tail -n 20 "$out/sdkmanager.txt"
  exit 1
}
note image_seconds $((SECONDS - start))
# The emulator links libpulse, which the runner's image lacks.
sudo apt-get install -y -qq --no-install-recommends libpulse0 > /dev/null || {
  sudo apt-get update -qq
  sudo apt-get install -y -qq --no-install-recommends libpulse0 > /dev/null
}
ldd "$ANDROID_HOME"/emulator/qemu/linux-x86_64/qemu-system-x86_64 | grep 'not found' || true
"$ANDROID_HOME/emulator/emulator" -accel-check
note emulator "$("$ANDROID_HOME/emulator/emulator" -version | grep -m1 -oE 'version [0-9.]+' | cut -d' ' -f2)"

export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"
start=$SECONDS
echo no | "$tools/avdmanager" create avd --force -n smoke -k "$image" > /dev/null
config="$ANDROID_AVD_HOME/smoke.avd/config.ini"
# A small phone: fewer pixels for the software GPU. A hardware keyboard keeps the soft one away
# from the tab bar.
cat >> "$config" <<INI
hw.lcd.width=720
hw.lcd.height=1560
hw.lcd.density=320
hw.keyboard=yes
hw.ramSize=4096
disk.dataPartition.size=6G
INI
nohup "$ANDROID_HOME/emulator/emulator" -avd smoke -port 5554 -no-window -no-audio -no-snapshot \
  -no-boot-anim -no-metrics -gpu swiftshader_indirect -cores 4 -memory 4096 > "$out/emulator.txt" 2>&1 &
timeout 420 adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" = 1 ]; do
  if [ $((SECONDS - start)) -gt 420 ]; then
    echo "The emulator didn't boot in 7 minutes."
    tail -n 30 "$out/emulator.txt"
    exit 1
  fi
  sleep 1
done
# adbd drops connections for a moment after boot.
tries=0
until [ "$(adb shell id -u 2> /dev/null | tr -d '\r')" = 0 ]; do
  tries=$((tries + 1))
  [ "$tries" -le 30 ] || { echo "adb root didn't take."; exit 1; }
  timeout 20 adb root || true
  timeout 20 adb wait-for-device || true
  sleep 1
done
note root_tries "$tries"
note boot_seconds $((SECONDS - start))
adb shell getprop ro.build.fingerprint
