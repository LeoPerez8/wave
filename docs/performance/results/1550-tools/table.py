import sys, runpy, io, contextlib
from perfetto.trace_processor import TraceProcessor
for t in sys.argv[1:]:
    tp=TraceProcessor(trace=t); q=lambda s: list(tp.query(s))
    p=q("select upid,pid from process where name='dev.leoperez.wave'")[0]
    th={x.utid:(x.tid,x.name or '') for x in q(f"select utid,tid,name from thread where upid={p.upid}")}
    main=[u for u,(a,n) in th.items() if a==p.pid][0]; rt=[u for u,(a,n) in th.items() if n=='RenderThread']; js=[u for u,(a,n) in th.items() if n=='mqt_v_js']
    inputs=q(f"select count(*) c from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} and s.name like 'deliverInputEvent%'")[0].c
    marks=q("select ts,name from slice where name like '1550 step%' order by ts"); end=q("select max(ts+dur) t from slice")[0].t
    print(f"\n### {t}: {inputs} input events in Wave")
    prev='?'
    for i,m in enumerate(marks):
        b=marks[i+1].ts if i+1<len(marks) else end
        ni=q(f"select s.ts from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} and s.name='activityNewIntent' and s.ts>{m.ts} and s.ts<{b} limit 1")
        if not ni: continue
        a=ni[0].ts; route=m.name[10:]
        W=a+1500e6  # the step's first 1.5 s
        run=lambda us: sum((r.t or 0) for r in q(f"select sum(min(ts+dur,{W})-max(ts,{a})) t from sched where utid in ({','.join(map(str,us))}) and ts<{W} and ts+dur>{a}"))/1e6
        fr=q(f"select s.ts,s.dur from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} and s.depth=0 and s.name like 'Choreographer#doFrame%' and s.ts>={a} and s.ts<{W} order by s.dur desc limit 1")
        f=fr[0] if fr else None
        def inside(pat):
            if not f: return 0
            r=q(f"select sum(s.dur) d from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} and s.name like '{pat}' and s.ts>={f.ts} and s.ts+s.dur<={f.ts+f.dur}")
            return (r[0].d or 0)/1e6
        txt=q(f"select count(*) c from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} and s.name='ReactTextView.onDraw' and s.ts>={f.ts} and s.ts+s.dur<={f.ts+f.dur}")[0].c if f else 0
        late=q(f"select count(*) c, sum(dur) d from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} and s.depth=0 and s.name like 'Choreographer#doFrame%' and s.ts>={a} and s.ts<{W} and s.dur>16.7e6")[0]
        img=q(f"select sum(s.dur) d from slice s join thread_track tt on s.track_id=tt.id where tt.utid={main} and s.depth=0 and s.name like '[ExpoImage] onResourceReady%' and s.ts>={a} and s.ts<{W}")[0].d or 0
        print(f"{prev:>21} -> {route:<21} | main {run([main]):4.0f} RT {run(rt):4.0f} JS {run(js):4.0f} ms (1.5 s) | longest frame {f.dur/1e6 if f else 0:4.0f} at +{(f.ts-a)/1e6 if f else 0:4.0f}: props {inside('%UPDATE_PROPS%'):4.0f} layout {inside('%UPDATE_LAYOUT%'):3.0f} create {inside('%createViewUnsafe%'):3.0f} record {inside('Record View#draw()'):4.0f} ({txt} texts) sync-wait {inside('postAndWait'):3.0f} | late {late.c} ({(late.d or 0)/1e6:.0f} ms) | image ready {img/1e6:.0f}")
        prev=route
