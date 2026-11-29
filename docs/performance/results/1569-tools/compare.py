"""The log's first frame against the trace's, per tap of a drive.sh trace (#1569).
    python compare.py <trace> <wave.log> <since ISO time>
Pairs each "Slow tab" line written since <since> with the trace's tap nearest its touch: the
line's time less its settle time and the line's 500 ms wait for blocks, against the device clock
drive.sh put in each tap's mark. A tap superseded before it settled writes no line. The trace's frame is the first UI frame that drew 10 or more text views
(the tab's own: 175 on Home, 26 on Library), by its RenderThread frame's end, counted from the
tap's first deliverInputEvent. The first mount over 3 ms (ff.py) isn't always the tab's."""
import re, sys
from datetime import datetime
from perfetto.trace_processor import TraceProcessor

trace, logfile, since = sys.argv[1:4]
tp = TraceProcessor(trace=trace)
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
drawn = []
for i, m in enumerate(marks):
    b = marks[i + 1].ts if i + 1 < len(marks) else m.ts + 4e9
    touch = on(main, "deliverInputEvent%", m.ts, b)
    if not touch:  # Wave never heard the tap: it wrote no line for it either
        continue
    a = touch[0].ts
    ui = q(
        f"select f.ts, f.dur, f.name from slice f join thread_track tt on f.track_id=tt.id where tt.utid={main} "
        f"and f.depth=0 and f.name like 'Choreographer#doFrame %' and f.ts>{a} and f.ts<{b} and "
        f"(select count(*) from slice t join thread_track t2 on t.track_id=t2.id where t2.utid={main} "
        f"and t.name='ReactTextView.onDraw' and t.ts>=f.ts and t.ts<f.ts+f.dur)>=10 order by f.ts limit 1"
    )
    vsync = ui[0].name.split()[-1] if ui else None
    frame = q(
        f"select s.ts, s.dur from slice s join thread_track tt on s.track_id=tt.id where tt.utid={rt} "
        f"and s.name='DrawFrames {vsync}' limit 1"
    ) if vsync else []
    wall = int(m.name.rsplit("@", 1)[1])
    drawn.append((wall, m.name[9:].split(" @")[0], (frame[0].ts + frame[0].dur - a) / 1e6 if frame else None))
DUR = r"(\d+(?:\.\d)?) (ms|s)"
LINE = re.compile(rf"^(\S+) I WaveTiming: Slow tab to (\S+) from \S+: response {DUR}, first frame {DUR}(?: on screen \(JS {DUR}\))?, settled {DUR}")
ms = lambda v, u: round(float(v) * (1000 if u == "s" else 1))
print("line | to | log on screen | log JS | trace | log - trace")
for raw in open(logfile, encoding="utf8"):
    l = LINE.match(raw)
    if not l or l.group(1) < since:
        continue
    first, settled = ms(l.group(5), l.group(6)), ms(l.group(9), l.group(10))
    js = None if l.group(7) is None else ms(l.group(7), l.group(8))
    # The line waits for the frame on screen (when Android saw it), then 500 ms for blocks.
    at = datetime.fromisoformat(l.group(1).replace("Z", "+00:00")).timestamp() * 1000
    tap = at - 500 - max(settled, first)
    near = min(drawn, key=lambda t: abs(t[0] - tap))
    if abs(near[0] - tap) > 1500:
        print(f"{l.group(1)[11:23]} | {l.group(2)} | no traced tap")
        continue
    d = near[2]
    trace_ms = "-" if d is None else f"{d:.0f}"
    diff = "" if d is None or js is None else f"{first - d:+.0f}"
    print(f"{l.group(1)[11:23]} | {l.group(2)} | {first if js is not None else '-'} | {js if js is not None else first} | {trace_ms} | {diff}")
