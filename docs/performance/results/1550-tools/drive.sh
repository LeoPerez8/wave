#!/bin/bash
# Records one Perfetto trace on the weak phone while wave:// links drive Wave (#1550).
#   SERIAL=<ip:port> OUT=perf-results/traces bash drive.sh <trace-name> <route>...
# Each route ("/" is Home) is sent 3 s apart (GAP=<s>) as a VIEW intent, after a check that
# Wave is in front (monkey brings it back otherwise; the step is flagged). Each step is marked
# in the trace as "1550 step <route>". Read-only: docs/agents/weak-phone.md.
export MSYS_NO_PATHCONV=1   # Git Bash would rewrite /settings and /data/... into Windows paths
S="-s ${SERIAL:?set SERIAL=<ip:port>}"; PKG=dev.leoperez.wave
OUT=${OUT:-perf-results/traces}; GAP=${GAP:-3}
CFG=$(git rev-parse --show-toplevel)/scripts/perf/perfetto.pbtx
mkdir -p "$OUT"
fg() { adb $S shell "dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity'" | grep -q "$PKG/"; }
bring() { fg && return 0; adb $S shell monkey -p $PKG 1 >/dev/null 2>&1; sleep 3; fg; }
name=$1; shift
bring || { echo "Wave isn't in front"; exit 2; }
pid=$(adb $S shell "perfetto --txt -c - -o /data/misc/perfetto-traces/$name.pftrace --background" < "$CFG" | tr -d '\r')
sleep 3
log=$OUT/$name.steps; : > "$log"; bad=0
for p in "$@"; do
  fg || { echo "another app was in front before $p: redo this trace" | tee -a "$log"; bad=1; bring; }
  echo "$(date +%s.%N) $p" >> "$log"
  adb $S shell "echo 'B|0|1550 step $p' > /sys/kernel/tracing/trace_marker; am start -a android.intent.action.VIEW -d 'wave://$p' $PKG >/dev/null; echo 'E|0' > /sys/kernel/tracing/trace_marker"
  sleep "$GAP"
done
fg || { echo "another app was in front at the end: redo this trace" | tee -a "$log"; bad=1; }
adb $S shell "kill -TERM $pid; while kill -0 $pid 2>/dev/null; do sleep 0.2; done"
adb $S pull /data/misc/perfetto-traces/$name.pftrace "$OUT/$name.pftrace" >/dev/null
adb $S shell rm -f /data/misc/perfetto-traces/$name.pftrace
exit $bad
