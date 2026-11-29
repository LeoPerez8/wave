"""Each UI frame of a drive.sh tap's first 1.5 s: when it began and ended, the mount it ran, how
many text views it drew, and when its RenderThread frame ended, in ms after the touch (#1569).
    python frames.py <trace> [tap index]"""
import sys
from perfetto.trace_processor import TraceProcessor

tp = TraceProcessor(trace=sys.argv[1])
q = lambda s: list(tp.query(s))
p = q("select upid,pid from process where name='dev.leoperez.wave'")[0]
th = {x.utid: (x.tid, x.name or "") for x in q(f"select utid,tid,name from thread where upid={p.upid}")}
main = [u for u, (a, n) in th.items() if a == p.pid][0]
rt = [u for u, (a, n) in th.items() if n == "RenderThread"][0]
sl = lambda utid, cond: q(f"select s.ts, s.dur, s.name from slice s join thread_track tt on s.track_id=tt.id where tt.utid={utid} and {cond} order by s.ts")
marks = q("select ts,name from slice where name like '1569 tap%' order by ts")
for i, m in enumerate(marks):
    if len(sys.argv) > 2 and i != int(sys.argv[2]): continue
    b = marks[i + 1].ts if i + 1 < len(marks) else m.ts + 4e9
    a = sl(main, f"s.name like 'deliverInputEvent%' and s.ts>{m.ts} and s.ts<{b}")[0].ts
    end = min(b, a + 1.5e9)
    frames = sl(main, f"s.name like 'Choreographer#doFrame %' and s.depth=0 and s.ts>{a} and s.ts<{end} and s.dur>4e6")
    texts = sl(main, f"s.name='ReactTextView.onDraw' and s.ts>{a} and s.ts<{end}")
    mounts = sl(main, f"s.name like 'MountItemDispatcher::mountViews%' and s.ts>{a} and s.ts<{end}")
    draws = {r.name.split()[-1]: r for r in sl(rt, f"s.name like 'DrawFrames %' and s.ts>{a} and s.ts<{end + 1e9}")}
    rows = []
    for f in frames:
        n = sum(1 for t in texts if f.ts <= t.ts < f.ts + f.dur)
        mt = max([x.dur for x in mounts if f.ts <= x.ts < f.ts + f.dur] or [0])
        d = draws.get(f.name.split()[-1])
        rows.append(f"[{(f.ts - a) / 1e6:.0f}-{(f.ts + f.dur - a) / 1e6:.0f} mount {mt / 1e6:.1f} text {n} drawn {((d.ts + d.dur - a) / 1e6) if d else float('nan'):.0f}]")
    print(f"{i:2} {m.name[9:]}: " + " ".join(rows[:8]))
