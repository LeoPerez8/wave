#!/bin/bash
# Records one Perfetto trace on an emulator while taps switch Wave's tabs (#1569).
#   SERIAL=emulator-5560 bash drive.sh <trace-name> <x,y>...
# Each tap is marked in the trace as "1569 tap <x,y> @<device epoch ms>" and sent GAP s apart
# (default 4). Wave's app log, read after, gives each tap's logged first frame; compare.py pairs
# them by the device's clock.
export MSYS_NO_PATHCONV=1
S="-s ${SERIAL:?set SERIAL=<adb serial>}"; PKG=dev.leoperez.wave
OUT=${OUT:-perf-results/traces}; GAP=${GAP:-4}
CFG=$(git rev-parse --show-toplevel)/scripts/perf/perfetto.pbtx
mkdir -p "$OUT"
name=$1; shift
pid=$(adb $S shell "perfetto --txt -c - -o /data/misc/perfetto-traces/$name.pftrace --background" < "$CFG" | tr -d '\r')
sleep 3
for p in "$@"; do
  adb $S shell "echo \"B|0|1569 tap $p @\$(date +%s%3N)\" > /sys/kernel/tracing/trace_marker; input tap ${p/,/ }; echo 'E|0' > /sys/kernel/tracing/trace_marker"
  sleep "$GAP"
done
adb $S shell "kill -TERM $pid; while kill -0 $pid 2>/dev/null; do sleep 0.2; done"
adb $S pull /data/misc/perfetto-traces/$name.pftrace "$OUT/$name.pftrace" >/dev/null
adb $S shell rm -f /data/misc/perfetto-traces/$name.pftrace
