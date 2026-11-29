"""One tap's first second in a drive.sh trace: Wave's input, mounts, UI frames and RenderThread
frames, in ms after the touch (#1569).  python tl.py <trace> <tap index from 0>"""
import sys
from perfetto.trace_processor import TraceProcessor

tp = TraceProcessor(trace=sys.argv[1])
q = lambda s: list(tp.query(s))
p = q("select upid,pid from process where name='dev.leoperez.wave'")[0]
th = {x.utid: (x.tid, x.name or "") for x in q(f"select utid,tid,name from thread where upid={p.upid}")}
main = [u for u, (a, n) in th.items() if a == p.pid][0]
rt = [u for u, (a, n) in th.items() if n == "RenderThread"][0]
js = [u for u, (a, n) in th.items() if n.startswith("mqt_v_js") or n.startswith("mqt_js")]
marks = q("select ts,name from slice where name like '1569 tap%' order by ts")
m = marks[int(sys.argv[2])]
touch = q(f"select s.ts from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} and s.name like 'deliverInputEvent%' and s.ts>{m.ts} order by s.ts limit 1")[0].ts
names = "s.name like 'deliverInputEvent%' or s.name like 'Choreographer#doFrame%' or s.name like 'MountItemDispatcher::mountViews%' or s.name like 'DrawFrame%' or s.name like 'IntBufferBatchMountItem::mountInstructions%'"
for r in q(f"select s.ts, s.dur, s.name, tt.utid from slice s join thread_track tt on s.track_id=tt.id where tt.utid in ({main},{rt}) and ({names}) and s.ts>{touch - 5e6} and s.ts<{touch + 1.2e9} order by s.ts"):
    who = "UI" if r.utid == main else "RT"
    if r.dur < 2e6 and "doFrame" in r.name: continue
    print(f"{who} {(r.ts - touch) / 1e6:7.1f} to {(r.ts + r.dur - touch) / 1e6:7.1f}  {r.name[:70]}")
