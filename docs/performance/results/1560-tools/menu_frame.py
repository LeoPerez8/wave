# Per long press in a Perfetto trace of Wave: from the hold delay elapsing to the menu's first pixels.
# python menu_frame.py <trace> [delay ms, 110 by default]
import sys,re
from perfetto.trace_processor import TraceProcessor
DELAY=int(sys.argv[2]) if len(sys.argv)>2 else 110
tp=TraceProcessor(trace=sys.argv[1]); q=lambda s: list(tp.query(s))
p=q("select upid,pid from process where name='dev.leoperez.wave'")[0]
th={x.utid:(x.tid,x.name or '') for x in q(f"select utid,tid,name from thread where upid={p.upid}")}
main=[u for u,(a,n) in th.items() if a==p.pid][0]; rt=[u for u,(a,n) in th.items() if n=='RenderThread'][0]
js=sorted([u for u,(a,n) in th.items() if n=='mqt_v_js'],key=lambda u:th[u][0])[0]
def cpu(u,s,e): return (q(f"select sum(min(ts+dur,{e})-max(ts,{s})) t from sched where utid={u} and ts<{e} and ts+dur>{s}")[0].t or 0)/1e6
def sl(u,cond,a,b): return q(f"select s.id,s.ts,s.dur,s.name from slice s join thread_track tt on s.track_id=tt.id where tt.utid={u} and {cond} and s.ts>={a} and s.ts<{b} order by s.ts")
def sumin(f,name,self_=False):
    rows=sl(main,f"s.name like '{name}'",f.ts,f.ts+f.dur); tot=0
    for r in rows:
        d=r.dur
        if self_: d-=(q(f"select coalesce(sum(dur),0) d from slice where parent_id={r.id}")[0].d)
        tot+=d
    return tot/1e6
downs=sl(main,"s.name like 'dispatchInputEvent MotionEvent ACTION_DOWN%'",0,2**62)
rows=[]
for i,d in enumerate(downs):
    t0=d.ts; end=downs[i+1].ts if i+1<len(downs) else t0+3000e6; lp=t0+DELAY*1e6
    cv=sl(main,"s.name like 'SurfaceMountingManager::createViewUnsafe(RNSVGSvgViewAndroid)%'",t0+300e6,end)
    if not cv: print(i,"no menu views"); continue
    frs=sl(main,"s.depth=0 and s.name like 'Choreographer#doFrame%'",cv[0].ts-500e6,end)
    frs=[x for x in frs if x.ts+x.dur>=cv[0].ts]
    f=[x for x in frs if sumin(x,'MountItemDispatcher::mountViews mountItems%')>=5][0]
    sd=sl(main,"s.name='syncAndDrawFrame'",f.ts,f.ts+f.dur)
    r=[x for x in sl(rt,"s.depth=0 and s.dur>1e6",(sd[0].ts if sd else f.ts),f.ts+f.dur+400e6)][0]
    px=(r.ts+r.dur-lp)/1e6
    pre=sl(main,"s.depth=0 and s.name like 'Choreographer#doFrame%' and s.dur>20e6",lp,f.ts)
    rows.append(dict(i=i,commit=(f.ts-lp)/1e6,px=px,js=cpu(js,lp,f.ts),jsmain=cpu(main,lp,f.ts),fr=f.dur/1e6,
        pre=sumin(f,'MountItemDispatcher::mountViews preMountItems')+sumin(f,'MountItemDispatcher::premountViews'),
        mount=sumin(f,'MountItemDispatcher::mountViews mountItems%'),rec=sumin(f,'Record View#draw()',True),text=sumin(f,'ReactTextView.onDraw'),sync=sumin(f,'syncAndDrawFrame'),
        rt=r.dur/1e6,glass=sum(x.dur for x in sl(rt,"s.name like 'drawLayer [WaveGlassBackdrop]%'",r.ts,r.ts+r.dur))/1e6,
        before=" ".join(f"+{(x.ts-lp)/1e6:.0f}:{x.dur/1e6:.0f}" for x in pre)))
hdr="hold | delay→menu commit frame starts | delay→first menu pixels | JS CPU before commit | main CPU before commit | commit frame (main) | premount | mount | draw record self | text draw | sync wait | RT frame | glass layers in RT | big main frames before"
print(hdr)
for r in rows: print(f"{r['i']} | {r['commit']:.0f} | {r['px']:.0f} | {r['js']:.0f} | {r['jsmain']:.0f} | {r['fr']:.0f} | {r['pre']:.0f} | {r['mount']:.0f} | {r['rec']:.0f} | {r['text']:.0f} | {r['sync']:.0f} | {r['rt']:.0f} | {r['glass']:.0f} | {r['before']}")
import statistics as st
for k in ['commit','px','js','fr','pre','mount','rec','sync','rt']:
    v=[r[k] for r in rows]; print(f"median {k}: {st.median(v):.0f} (min {min(v):.0f}, max {max(v):.0f})")
