import sys
from perfetto.trace_processor import TraceProcessor
for t in sys.argv[1:]:
    tp=TraceProcessor(trace=t); q=lambda s: list(tp.query(s))
    p=q("select upid,pid from process where name='dev.leoperez.wave'")[0]
    th={x.utid:(x.tid,x.name or '') for x in q(f"select utid,tid,name from thread where upid={p.upid}")}
    main=[u for u,(a,n) in th.items() if a==p.pid][0]; rt=[u for u,(a,n) in th.items() if n=='RenderThread'][0]
    marks=q("select ts,name from slice where name like '1550 step%' order by ts"); prev='?'
    for i,m in enumerate(marks):
        b=marks[i+1].ts if i+1<len(marks) else m.ts+3.4e9; r=m.name[10:]
        ni=q(f"select s.ts from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} and s.name='activityNewIntent' and s.ts>{m.ts} and s.ts<{b} limit 1")
        if not ni: continue
        a=ni[0].ts
        mt=q(f"select s.ts from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} and s.name like 'MountItemDispatcher::mountViews mountItems%' and s.dur>3e6 and s.ts>{a} and s.ts<{b} order by s.ts limit 1")
        if not mt: print(f"{t[7:9]} {prev:>21} -> {r:<21} no mount"); prev=r; continue
        d=q(f"select s.ts+s.dur e from slice s join thread_track tt on s.track_id=tt.id where tt.utid={rt} and s.name like 'DrawFrame%' and s.ts>{mt[0].ts} order by s.ts limit 1")
        print(f"{t[7:9]} {prev:>21} -> {r:<21} mount at +{(mt[0].ts-a)/1e6:4.0f}, first frame drawn +{(d[0].e-a)/1e6:4.0f} ms")
        prev=r
