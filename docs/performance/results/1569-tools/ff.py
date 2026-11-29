"""Per tap in a drive.sh trace: the touch, the first mount after it and the first frame drawn
after that mount (RenderThread DrawFrame's end), in ms after the touch (#1569).
    python ff.py <trace>...
The touch is the tap's first deliverInputEvent on Wave's main thread: Android stamps the
MotionEvent a little earlier, so the trace's numbers run a few ms short of the log's."""
import sys
from perfetto.trace_processor import TraceProcessor

for t in sys.argv[1:]:
    tp = TraceProcessor(trace=t)
    q = lambda s: list(tp.query(s))
    p = q("select upid,pid from process where name='dev.leoperez.wave'")[0]
    th = {x.utid: (x.tid, x.name or "") for x in q(f"select utid,tid,name from thread where upid={p.upid}")}
    main = [u for u, (a, n) in th.items() if a == p.pid][0]
    rt = [u for u, (a, n) in th.items() if n == "RenderThread"][0]
    on = lambda utid, name, after, before, extra="": q(
        f"select s.ts, s.dur from slice s join thread_track tt on s.track_id=tt.id where tt.utid={utid} "
        f"and s.name like '{name}' and s.ts>{after} and s.ts<{before} {extra} order by s.ts limit 1"
    )
    marks = q("select ts,name from slice where name like '1569 tap%' order by ts")
    for i, m in enumerate(marks):
        b = marks[i + 1].ts if i + 1 < len(marks) else m.ts + 4e9
        touch = on(main, "deliverInputEvent%", m.ts, b)
        if not touch:
            print(f"{m.name}: no input"); continue
        a = touch[0].ts
        mount = on(main, "MountItemDispatcher::mountViews mountItems%", a, b, "and s.dur>3e6")
        if not mount:
            print(f"{m.name}: no mount"); continue
        frame = on(rt, "DrawFrame%", mount[0].ts, b)
        doframe = q(
            f"select s.ts, s.dur from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} "
            f"and s.name like 'Choreographer#doFrame%' and s.ts<={mount[0].ts} and s.ts+s.dur>={mount[0].ts} order by s.ts desc limit 1"
        )
        long = f", its UI frame {doframe[0].dur / 1e6:.0f} ms" if doframe else ""
        drawn = (frame[0].ts + frame[0].dur - a) / 1e6 if frame else float("nan")
        print(f"{m.name}: mount at +{(mount[0].ts - a) / 1e6:.0f}{long}, first frame drawn +{drawn:.0f} ms")
