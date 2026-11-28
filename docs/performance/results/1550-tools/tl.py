import sys
from perfetto.trace_processor import TraceProcessor
t=sys.argv[1]; want=sys.argv[2:]
tp=TraceProcessor(trace=t); q=lambda s: list(tp.query(s))
p=q("select upid,pid from process where name='dev.leoperez.wave'")[0]
th={x.utid:(x.tid,x.name or '') for x in q(f"select utid,tid,name from thread where upid={p.upid}")}
main=[u for u,(a,n) in th.items() if a==p.pid][0]; rt=[u for u,(a,n) in th.items() if n=='RenderThread']; js=[u for u,(a,n) in th.items() if n=='mqt_v_js']
marks=q("select ts,name from slice where name like '1550 step%' order by ts")
for i,m in enumerate(marks):
    route=m.name[10:]
    if route not in want: continue
    b=marks[i+1].ts if i+1<len(marks) else m.ts+3e9
    a=q(f"select s.ts from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} and s.name='activityNewIntent' and s.ts>{m.ts} and s.ts<{b} limit 1")[0].ts
    print(f"\n### {route} (index {i})")
    line=""
    for k in range(0,1400,50):
        s,e=a+k*1e6,a+(k+50)*1e6
        r=lambda us: (q(f"select sum(min(ts+dur,{e})-max(ts,{s})) t from sched where utid in ({','.join(map(str,us))}) and ts<{e} and ts+dur>{s}")[0].t or 0)/1e6
        line+=f"{k:>5}: JS {r(js):3.0f} main {r([main]):3.0f} RT {r(rt):3.0f}\n"
    print(line)
    for f in q(f"select s.ts,s.dur from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} and s.depth=0 and (s.name like 'Choreographer#doFrame%' or s.name like '[ExpoImage]%') and s.ts>={a} and s.ts<{a}+1400e6 and s.dur>6e6 order by s.ts"):
        kids=q(f"select s.name as name,s.dur as dur,s.depth as depth from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} and s.ts>={f.ts} and s.ts+s.dur<={f.ts+f.dur} and s.depth between 2 and 4 and s.dur>2e6 order by s.dur desc limit 4")
        print(f"   +{(f.ts-a)/1e6:5.0f} {f.dur/1e6:5.0f} ms: "+"; ".join(f"{k.name[:60]} {k.dur/1e6:.0f}" for k in kids))
    d=q(f"select s.ts,s.dur from slice s join thread_track tt on s.track_id=tt.id where tt.utid in ({','.join(map(str,rt))}) and s.name like 'DrawFrame%' and s.ts>={a} and s.ts<{a}+1400e6 order by s.ts")
    print("   DrawFrames (start+dur):", " ".join(f"{(x.ts-a)/1e6:.0f}+{x.dur/1e6:.0f}" for x in d[:25]))
