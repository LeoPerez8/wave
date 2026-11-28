# Per long press: CPU per thread from the delay to the first large mount, and from it to the menu's views.
# python before_menu.py <trace> [delay ms, 110 by default]
import sys,re
from perfetto.trace_processor import TraceProcessor
tp=TraceProcessor(trace=sys.argv[1]); q=lambda s: list(tp.query(s))
p=q("select upid,pid from process where name='dev.leoperez.wave'")[0]
th={x.utid:(x.tid,x.name or '') for x in q(f"select utid,tid,name from thread where upid={p.upid}")}
main=[u for u,(a,n) in th.items() if a==p.pid][0]
def cpu(s,e): return {f"{th[r.utid][1]}/{th[r.utid][0]}":r.t/1e6 for r in q(f"select utid,sum(min(ts+dur,{e})-max(ts,{s})) t from sched where utid in ({','.join(map(str,th))}) and ts<{e} and ts+dur>{s} group by utid") if r.t>3e6}
def sl(cond,a,b): return q(f"select s.id,s.ts,s.dur,s.name from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} and {cond} and s.ts>={a} and s.ts<{b} order by s.ts")
downs=sl("s.name like 'dispatchInputEvent MotionEvent ACTION_DOWN%'",0,2**62)
for i,d in enumerate(downs):
    lp=d.ts+(int(sys.argv[2]) if len(sys.argv)>2 else 110)*1e6; end=downs[i+1].ts if i+1<len(downs) else d.ts+3e9
    cv=sl("s.name like 'SurfaceMountingManager::createViewUnsafe(RNSVGSvgViewAndroid)%'",d.ts+300e6,end)[0]
    mid=[x for x in sl("s.name like 'IntBufferBatchMountItem::mountInstructions::%'",lp,cv.ts-30e6)]
    big=[x for x in mid if x.dur>3e6]
    m=big[0] if big else None
    print(f"hold {i}: views at +{(cv.ts-lp)/1e6:.0f} after delay; first big mount before menu: "+(f"+{(m.ts-lp)/1e6:.0f} {m.name[-40:]} {m.dur/1e6:.0f}ms" if m else "none"))
    if m:
        print("   delay->it:", {k:round(v) for k,v in cpu(lp,m.ts).items()})
        print("   it->menu :", {k:round(v) for k,v in cpu(m.ts,cv.ts).items()})
    else: print("   delay->menu:", {k:round(v) for k,v in cpu(lp,cv.ts).items()})
