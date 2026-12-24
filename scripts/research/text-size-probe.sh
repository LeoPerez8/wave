#!/usr/bin/env bash
# PROBE for #2776, removed with TextSizeProbe.kt. Repeats the ticket's steps on an emulator running a
# build of this branch (pt-BR, Wave open on Home) and prints what TextSizeProbe logged for each run.
#   scripts/research/text-size-probe.sh <adb-serial> [text|display] [runs] [seconds between changes]
# A run takes about 25 s; 3 runs fit in the default time. Screenshots go to the folder it prints.
set -euo pipefail
serial="$1"; kind="${2:-text}"; runs="${3:-3}"; gap="${4:-3}"
device() { MSYS_NO_PATHCONV=1 adb -s "$serial" "$@"; }
out="$(mktemp -d)"; echo "Output: $out"
density="$(device shell wm density | tr -dc '0-9\n' | tail -1)"

size() { # large | normal
  if [ "$kind" = text ]; then
    device shell settings put system font_scale "$([ "$1" = large ] && echo 1.3 || echo 1.0)"
  elif [ "$1" = large ]; then device shell wm density $((density * 7 / 8))
  else device shell wm density "$density"; fi
}
trap 'size normal' EXIT

tab() { # the tab's label; the match lowest on the screen is the bar's
  device shell uiautomator dump /sdcard/probe.xml >/dev/null
  local at
  at="$(device exec-out cat /sdcard/probe.xml | tr '>' '\n' | grep -E "(text|content-desc)=\"$1[\",]" |
    sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/' | sort -k2 -n | tail -1)"
  [ -n "$at" ] || { echo "No tab '$1' on screen" >&2; exit 1; }
  read -r l t r b <<<"$at"
  device shell input tap $(((l + r) / 2)) $(((t + b) / 2))
}

for run in $(seq "$runs"); do
  tab "${HOME_TAB:-Início}"; sleep 1
  device logcat -c
  tab "${SEARCH_TAB:-Buscar}"; sleep 1
  size large; sleep "$gap"
  size normal; sleep 2
  device exec-out screencap -p >"$out/$run-search.png"
  tab "${HOME_TAB:-Início}"; sleep 7
  device exec-out screencap -p >"$out/$run-home.png"
  device logcat -d -s WaveTextProbe:V | tee "$out/$run.log" | sed "s/^/[$run] /"
done
