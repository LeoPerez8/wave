import sys
from collections import defaultdict
from perfetto.trace_processor import TraceProcessor
tp=TraceProcessor(trace=sys.argv[1]); q=lambda s: list(tp.query(s))
p=q("select upid,pid from process where name='dev.leoperez.wave'")[0]
th={x.utid:(x.tid,x.name or '') for x in q(f"select utid,tid,name from thread where upid={p.upid}")}
main=[u for u,(a,n) in th.items() if a==p.pid][0]; rt=[u for u,(a,n) in th.items() if n=='RenderThread'][0]
marks=q("select ts,name from slice where name like '1550 step%' order by ts")
def agg(a,b,label):
    d=q(f"select s.ts,s.dur from slice s join thread_track tt on s.track_id=tt.id where tt.utid={rt} and s.name like 'DrawFrame%' and s.ts>={a} and s.ts<{b} and s.dur>20e6")
    if not d: print(label,'none'); return
    tot=defaultdict(float)
    for f in d:
        for k in q(f"select s.name as n,s.dur as d,s.depth as dp from slice s join thread_track tt on s.track_id=tt.id where tt.utid={rt} and s.ts>={f.ts} and s.ts+s.dur<={f.ts+f.dur} and s.depth between 1 and 4"):
            tot[(k.dp,k.n[:70])]+=k.d
    print(f"{label}: {len(d)} DrawFrames >20 ms, mean {sum(x.dur for x in d)/len(d)/1e6:.0f} ms; per frame:")
    for (dp,n),t in sorted(tot.items(),key=lambda kv:-kv[1])[:14]: print(f"   d{dp} {t/len(d)/1e6:5.1f}  {n}")
for i,m in enumerate(marks):
    r=m.name[10:]; b=marks[i+1].ts if i+1<len(marks) else m.ts+3.4e9
    if r in ('/settings','/'): agg(m.ts,b,f"{i} {r}")
