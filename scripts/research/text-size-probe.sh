#!/usr/bin/env bash
# PROBE for #2776, removed with TextSizeProbe.kt. Repeats the ticket's steps on an emulator running a
# build of this branch (pt-BR, Wave open on Home) and prints what TextSizeProbe logged for each run.
#   scripts/research/text-size-probe.sh <adb-serial> [text|display] [runs] [seconds between changes]
# A run takes about 15 s; 3 runs fit in the default time. Screenshots go to the folder it prints.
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

place() { # the middle of the tab labelled $1; the match lowest on the screen is the bar's
  tr '>' '\n' <"$out/screen.xml" | grep -E "(text|content-desc)=\"$1[\",]" |
    sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/' | sort -k2 -n | tail -1 |
    awk '{ print int(($1 + $3) / 2), int(($2 + $4) / 2) }'
}
device shell uiautomator dump /sdcard/probe.xml >/dev/null
device exec-out cat /sdcard/probe.xml >"$out/screen.xml"
home="$(place "${HOME_TAB:-Início}")"; search="$(place "${SEARCH_TAB:-Buscar}")"
[ -n "$home" ] && [ -n "$search" ] || { echo "No tab bar on screen" >&2; exit 1; }
tab() { device shell input tap $1; }

for run in $(seq "$runs"); do
  tab "$home"; sleep 1
  device logcat -c
  tab "$search"; sleep 1
  size large; sleep "$gap"
  size normal; sleep 2
  device exec-out screencap -p >"$out/$run-search.png"
  tab "$home"; sleep 7
  device exec-out screencap -p >"$out/$run-home.png"
  device logcat -d -s WaveTextProbe:V | tee "$out/$run.log" | sed "s/^/[$run] /"
done
