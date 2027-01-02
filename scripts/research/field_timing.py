"""Compares Wave's field timing across builds from the app logs phones uploaded.

Reads the wave-log-*.txt files scripts/fetch-logs.sh writes (one per account) and prints, per build
group, the "Speed since" summaries by tap kind, the first Now Playing open of each process, slow
lines, dropped frames, hitches and freezes. Phones show as D1, D2, ... in file order; nothing it
prints names an account. Edit group() for another before/after split.

    python -I scripts/research/field_timing.py <folder with wave-log-*.txt>

First used for docs/performance/2209-field-logs.md.
"""
import json, re, sys, glob, os

LINE = re.compile(r'^(\d{4}-\d\d-\d\dT[\d:.]+Z) ([IWEF]) ([^:]+): (.*)$')
STARTED = re.compile(r'^Wave (\d+)\.(\d+)\.(\d+)(-ti)? \(build \d+, \w+ @ (\w+)\) started$')
SPEED = re.compile(r'^Speed since (\d\d:\d\d) \(Wave ([\d.]+)(?:-ti)? @ \w+\): (.*)$')
DUR = r'([\d.]+) (ms|s)'

def ms(v, u):
    return float(v) * (1000 if u == 's' else 1)

KINDS = ['tab', 'push', 'pop', 'Now Playing open', 'Now Playing close', 'Queue', 'Related open',
         'Related close', 'long-press menu after its delay', 'artist link', 'album link', 'choice card']

def parse_speed(body):
    out = {'kinds': {}, 'screens': {}, 'taps': None}
    for seg in body.split('; '):
        m = re.match(r'^(\d+) taps$', seg)
        if m:
            out['taps'] = int(m.group(1)); continue
        # Since #2786: how much of the use was timed, and what was only counted, by kind and screen.
        m = re.match(r'^timed (\d+) of (\d+) interactions', seg)
        if m:
            out['interactions'] = int(m.group(2)); continue
        m = re.match(r'^counted only \d+: (.*)$', seg)
        if m:
            out['counted'] = {name: int(n) for name, n in re.findall(r'(?:^|, )(.+?) (\d+)(?=, |$)', m.group(1))}
            continue
        m = re.match(r'^slow (\d+), lost (\d+), hitches (\d+) \(longest ' + DUR + r'\)', seg)
        if m:
            out['slow'], out['lost'], out['hitches'] = int(m.group(1)), int(m.group(2)), int(m.group(3))
            out['hitch_longest'] = ms(m.group(4), m.group(5)); continue
        m = re.match(r'^screen (\S+) content median ' + DUR + ' p90 ' + DUR + r'(?:, missed frames (\d+))?', seg)
        if m:
            out['screens'][m.group(1)] = {'median': ms(m.group(2), m.group(3)), 'p90': ms(m.group(4), m.group(5)),
                                          'missed': int(m.group(6)) if m.group(6) else None}
            continue
        for k in KINDS:
            if seg.startswith(k + ' '):
                rest = seg[len(k) + 1:]
                m = re.match(r'^(\d+) (.*)$', rest)
                if not m: break
                n, rest = int(m.group(1)), m.group(2)
                metrics = {}
                for part in rest.split(', '):
                    mm = re.match(r'^(JS first frame|first frame|response)?(?: \(([^)]*)\))? ?median ' + DUR + ' p90 ' + DUR, part)
                    if mm:
                        label = mm.group(1) or 'unlabelled'
                        metrics[label] = {'median': ms(mm.group(3), mm.group(4)), 'p90': ms(mm.group(5), mm.group(6))}
                        if mm.group(2): metrics[label]['note'] = mm.group(2)
                out['kinds'][k] = {'n': n, **metrics}
                break
    return out

SLOW = re.compile(r'^Slow (tab|push|pop|Now Playing open|Now Playing close|Queue|Related open|Related close) ')
def parse_slow(body):
    m = SLOW.match(body)
    if not m: return None
    d = {'kind': m.group(1)}
    for key, pat in [('response', r'response ' + DUR), ('first_frame', r'first frame ' + DUR),
                     ('settled', r'settled ' + DUR), ('held', r'held ' + DUR), ('js_waited', r'JS waited ' + DUR),
                     ('longest_js_block', r'longest JS block ' + DUR)]:
        mm = re.search(pat, body)
        if mm: d[key] = ms(mm.group(1), mm.group(2))
    mm = re.search(r'meanwhile: ([^;]*)', body)
    if mm: d['meanwhile'] = mm.group(1)
    # Since #3449: a swipe's milestones again, without the finger's own travel.
    mm = re.search(r"from the finger's lift at \+" + DUR + ': response ' + DUR + ', first frame ' + DUR, body)
    if mm:
        d['lift'], d['lift_response'], d['lift_first_frame'] = (ms(*mm.group(i, i + 1)) for i in (1, 3, 5))
    return d

# Since #3449: a page a flight opened, its Back, and a swipe to a Queue that wasn't ready.
OPENING = re.compile(r'^Flight to (\w+) page: (left all drawn|left late|gave up) (\d+) ms after the tap')
HOME = re.compile(r'^Flight home from (\w+) page: (covered|already covered) (\d+) ms after it left')
COLD = re.compile(r'^Cold Queue swipe: (\w+), lifted after (\d+) ms, heard (\d+) ms later$')
def parse_flight(body):
    steps = {name: int(n) for name, n in re.findall(r', (landed|last image loaded|heard|moving|released) (\d+) ms', body)}
    m = OPENING.match(body)
    if m: return {'type': 'opening', 'page': m.group(1), 'how': m.group(2), 'left': int(m.group(3)), **steps}
    m = HOME.match(body)
    if m: return {'type': 'home', 'page': m.group(1), 'how': m.group(2), 'covered': int(m.group(3)), **steps}
    m = COLD.match(body)
    if m: return {'type': 'coldswipe', 'how': m.group(1), 'swiped': int(m.group(2)), 'late': int(m.group(3))}
    return None

def collect(folder):
    rows = []
    for dev_i, path in enumerate(sorted(glob.glob(os.path.join(folder, 'wave-log-*.txt')))):
        dev = 'D%d' % (dev_i + 1)
        with open(path, encoding='utf-8', errors='replace') as f:
            text = f.read()
        head = text.split('\n\n', 1)[0].splitlines()
        phone = next((h[7:] for h in head if h.startswith('Phone: ')), '?')
        android = next((h for h in head if h.startswith('Android')), '?')
        lines = sorted(set(l for l in text.splitlines() if LINE.match(l)))
        version, proc = None, 0
        for l in lines:
            t, lvl, tag, body = LINE.match(l).groups()
            base = {'dev': dev, 'phone': phone, 'android': android, 't': t, 'proc': proc, 'version': version}
            m = STARTED.match(body) if tag == 'app' else None
            if m:
                proc += 1
                version = '%s.%s.%s' % m.group(1, 2, 3)
                rows.append({**base, 'proc': proc, 'version': version, 'type': 'start'}); continue
            if tag == 'WaveTiming':
                m = SPEED.match(body)
                if m:
                    rows.append({**base, 'type': 'speed', 'since': m.group(1), 'sver': m.group(2), **parse_speed(m.group(3))}); continue
                s = parse_slow(body)
                if s:
                    rows.append({**base, 'type': 'slow', **s}); continue
                flight = parse_flight(body)
                if flight:
                    rows.append({**base, **flight}); continue
                mm = re.match(r'^JS blocked (\d+) ms', body)
                if mm: rows.append({**base, 'type': 'jsblock', 'ms': int(mm.group(1))}); continue
                if body.startswith('Short JS blocks since '):
                    # Since #3390 blocks under 100 ms are only counted: one row each, at their mean.
                    for part in body.split('; ')[1:]:
                        mm = re.match(r'^.+ (\d+) in ' + DUR, part)
                        if mm: rows += [{**base, 'type': 'jsblock', 'ms': ms(mm.group(2), mm.group(3)) / int(mm.group(1))}] * int(mm.group(1))
                    continue
                mm = re.match(r'^(JS|Main) thread busy ' + DUR, body)
                if mm: rows.append({**base, 'type': 'hitch', 'thread': mm.group(1), 'ms': ms(mm.group(2), mm.group(3))}); continue
                mm = re.match(r'^(.+?) to (\S.*?) missed (\d+ frames .*)', body)
                if mm:
                    # Since #3390 both threads share a line: "missed 3 frames (longest gap 50 ms; JS), 2 frames (…; UI)".
                    for n, gap, unit, lane in re.findall(r'(\d+) frames \(longest gap ' + DUR + r'; (JS|UI)\)', mm.group(3)):
                        rows.append({**base, 'type': 'missed', 'kind': mm.group(1), 'lane': lane, 'n': int(n), 'gap': ms(gap, unit)})
                    continue
            if tag == 'freeze' and 'has not responded' in body:
                rows.append({**base, 'type': 'freeze', 'thread': 'JS' if 'JS thread' in body else 'main'}); continue
            if tag == 'app' and ('previous session' in body.lower() or 'earlier session' in body.lower()):
                kind = 'other'
                b = body.lower()
                if 'low memory' in b: kind = 'lowmem'
                elif 'anr' in b or 'not responding' in b: kind = 'anr'
                elif 'crash' in b: kind = 'crash'
                rows.append({**base, 'type': 'exit', 'kind': kind}); continue
    return rows

# ---- report

import statistics, collections

rows = collect(sys.argv[1])

def vt(v):
    return tuple(int(x) for x in v.split('.')) if v else (0, 0, 0)

def group(v):
    t = vt(v)
    if t >= (1, 72, 1): return 'after-1.72'
    if t == (1, 71, 0): return 'after-1.71.0'
    if (1, 60, 0) <= t <= (1, 72, 0): return 'before'      # 1.71.1 and 1.72.0 shipped the revert
    if (1, 48, 0) <= t < (1, 60, 0): return 'before-older'
    return None

GROUPS = ['before-older', 'before', 'after-1.71.0', 'after-1.72']
AFTER_DEVS = sorted({r['dev'] for r in rows if group(r.get('sver') or r.get('version')) in ('after-1.71.0', 'after-1.72')})
print('devices with after data:', AFTER_DEVS)
for d in sorted({r['dev'] for r in rows}):
    vs = sorted({r['version'] for r in rows if r['dev'] == d and r['type'] == 'start'}, key=vt)
    ph = next(r['phone'] for r in rows if r['dev'] == d)
    print(d, ph, vs[0] if vs else '-', '..', vs[-1] if vs else '-')

def wmed(items):
    """n-weighted median of per-window medians (approximation of the pooled median)."""
    xs = sorted(items)
    tot = sum(n for _, n in xs)
    if not tot: return None
    acc = 0
    for v, n in xs:
        acc += n
        if acc >= tot / 2: return v

speeds = [r for r in rows if r['type'] == 'speed']
print('\n== Speed summaries: per kind, first frame on screen (n-weighted median of window medians / max of window p90s weighted median)')
def table(dev_filter, label):
    print('\n--', label)
    kinds = ['tab', 'push', 'pop', 'Now Playing open', 'Now Playing close', 'Queue', 'long-press menu after its delay']
    for metric in ['first frame', 'response']:
        print(' metric:', metric)
        for k in kinds:
            cells = []
            for g in GROUPS:
                med, p90, n, w, devs = [], [], 0, 0, set()
                for s in speeds:
                    if group(s['sver']) != g or not dev_filter(s['dev']): continue
                    kk = s['kinds'].get(k)
                    if not kk or metric not in kk: continue
                    med.append((kk[metric]['median'], kk['n'])); p90.append((kk[metric]['p90'], kk['n']))
                    n += kk['n']; w += 1; devs.add(s['dev'])
                cells.append('%s n=%d w=%d d=%d med=%s p90~%s' % (g, n, w, len(devs), wmed(med), wmed(p90)) if n else '%s -' % g)
            print('  %-32s | ' % k + ' | '.join(cells))
table(lambda d: True, 'all devices')
table(lambda d: d in AFTER_DEVS, 'only devices that have after data (within-device)')
for d in AFTER_DEVS:
    table(lambda x, d=d: x == d, 'device ' + d)

print('\n== Taps / slow / hitches from summaries')
for g in GROUPS:
    for devset, lab in [(None, 'all'), (AFTER_DEVS, 'paired')]:
        ss = [s for s in speeds if group(s['sver']) == g and (devset is None or s['dev'] in devset)]
        taps = sum(s['taps'] or 0 for s in ss); slow = sum(s.get('slow', 0) for s in ss)
        lost = sum(s.get('lost', 0) for s in ss); hit = sum(s.get('hitches', 0) for s in ss)
        print(' %-13s %-6s windows=%d taps=%d slow=%d (%.0f%%) lost=%d hitches=%d (%.1f/100 taps)' % (
            g, lab, len(ss), taps, slow, 100 * slow / taps if taps else 0, lost, hit, 100 * hit / taps if taps else 0))

def spread(values):
    xs = sorted(values)
    return 'n=%d median=%d p90=%d max=%d' % (len(xs), statistics.median(xs), xs[-(-len(xs) * 9 // 10) - 1], xs[-1]) if xs else 'n=0'

print('\n== Pages a flight opened, their Back, and swipes to the Queue (#3449), ms')
for page in sorted({r['page'] for r in rows if r['type'] in ('opening', 'home')}):
    opened = [r for r in rows if r['type'] == 'opening' and r['page'] == page]
    print(' %s: %s' % (page, ', '.join('%s %d' % c for c in collections.Counter(r['how'] for r in opened).most_common()) or 'no opening'))
    for name, a, b in [('tap to landed', None, 'landed'), ('tap to left', None, 'left'), ('landed to left', 'landed', 'left'),
                       ('image loaded to heard', 'last image loaded', 'heard'), ('image loaded to left', 'last image loaded', 'left')]:
        print('  %-24s %s' % (name, spread([r[b] - (r[a] if a else 0) for r in opened if b in r and (a is None or a in r)])))
    homes = [r for r in rows if r['type'] == 'home' and r['page'] == page]
    for name, a, b in [('covered to released', 'covered', 'released'), ('covered to moving', 'covered', 'moving')]:
        print('  %-24s %s' % (name, spread([r[b] - r[a] for r in homes if b in r])))
cold = [r for r in rows if r['type'] == 'coldswipe']
print(' cold Queue swipes: %s' % (', '.join('%s %d' % c for c in collections.Counter(r['how'] for r in cold).most_common()) or 'none'))
print('  %-24s %s' % ('lift to JS', spread([r['late'] for r in cold])))
print('  %-24s %s' % ('slow Queue, from lift', spread([r['lift_first_frame'] for r in rows if r['type'] == 'slow' and 'lift' in r])))

print('\n== Share of interactions timed (builds that count them all, #2786)')
counting = [s for s in speeds if 'interactions' in s]
if counting:
    timed = sum(s['taps'] or 0 for s in counting); every = sum(s['interactions'] for s in counting)
    print(' windows=%d timed=%d of %d (%.0f%%)' % (len(counting), timed, every, 100 * timed / every if every else 0))
    totals = collections.Counter()
    for s in counting: totals.update(s.get('counted', {}))
    for name, n in totals.most_common(): print('  %-40s %d' % (name, n))
else:
    print(' none')

print('\n== First Now Playing open per process (exact when the first window holding an open has exactly one)')
by_proc = collections.defaultdict(list)
for r in rows:
    by_proc[(r['dev'], r['proc'])].append(r)
first = collections.defaultdict(list); later = collections.defaultdict(list); unknown = collections.Counter()
first_slow = collections.defaultdict(list)
for (d, p), rs in by_proc.items():
    st = [r for r in rs if r['type'] == 'start']
    if not st: continue
    g = group(st[0]['version'])
    if not g: continue
    found = False
    for r in rs:
        if r['type'] != 'speed': continue
        k = r['kinds'].get('Now Playing open')
        if not k: continue
        if not found:
            found = True
            if k['n'] == 1:
                first[g].append((d, k['first frame']['median'], k['response']['median'], k.get('JS first frame', {}).get('median')))
            else:
                unknown[g] += 1
                later[g].append((k['first frame']['median'], k['n'] - 1))  # rough: window mixes the first open
        else:
            later[g].append((k['first frame']['median'], k['n']))
    sl = [r for r in rs if r['type'] == 'slow' and r['kind'] == 'Now Playing open']
    if sl: first_slow[g].append(sl[0])
for g in GROUPS:
    f = first[g]
    if f:
        ff = [x[1] for x in f]; rr = [x[2] for x in f]
        print(' %-13s first opens exact=%d (devices %d; %d processes had >1 in their first window) first-frame median=%.0f p90=%.0f max=%.0f | response median=%.0f p90=%.0f' % (
            g, len(f), len({x[0] for x in f}), unknown[g], statistics.median(ff), sorted(ff)[int(0.9 * (len(ff) - 1))], max(ff), statistics.median(rr), sorted(rr)[int(0.9 * (len(rr) - 1))]))
        print('   values:', sorted((x[0], x[1]) for x in f))
    lt = later[g]
    if lt: print('   later opens: n=%d weighted median of window medians=%s' % (sum(n for _, n in lt), wmed([x for x in lt if x[1] > 0])))
    if f and AFTER_DEVS:
        pf = [x[1] for x in f if x[0] in AFTER_DEVS]
        if pf: print('   paired devices first-open: n=%d median=%.0f max=%.0f' % (len(pf), statistics.median(pf), max(pf)))

print('\n== Slow Now Playing open lines')
for g in GROUPS:
    sl = [r for r in rows if r['type'] == 'slow' and r['kind'] == 'Now Playing open' and group(r['version']) == g]
    if not sl: continue
    ff = sorted(r.get('first_frame', 0) for r in sl); st = sorted(r.get('settled', 0) for r in sl if 'settled' in r)
    print(' %-13s n=%d first frame median=%.0f p90=%.0f | settled median=%s' % (g, len(sl), statistics.median(ff), ff[int(.9 * (len(ff) - 1))], statistics.median(st) if st else None))

print('\n== Per-process stability (all devices / paired devices)')
for g in GROUPS:
    for devset, lab in [(None, 'all'), (AFTER_DEVS, 'paired')]:
        sel = lambda r: group(r['version']) == g and (devset is None or r['dev'] in devset)
        procs = len({(r['dev'], r['proc']) for r in rows if r['type'] == 'start' and sel(r)})
        fr = sum(1 for r in rows if r['type'] == 'freeze' and sel(r))
        hitch = [r['ms'] for r in rows if r['type'] == 'hitch' and sel(r)]
        jsb = [r['ms'] for r in rows if r['type'] == 'jsblock' and sel(r)]
        taps = sum(s['taps'] or 0 for s in speeds if group(s['sver']) == g and (devset is None or s['dev'] in devset))
        print(' %-13s %-6s processes=%d freezes=%d hitch lines=%d JS blocks>50ms=%d (%.1f/100 taps, median %s ms)' % (
            g, lab, procs, fr, len(hitch), len(jsb), 100 * len(jsb) / taps if taps else 0, statistics.median(jsb) if jsb else None))
# exits are logged at the next launch, so attribute to the version that was running before it: previous start
print('\n== Session ends recorded by Android (attributed to the version before the launch that logged them)')
ex = collections.Counter()
for (d, p), rs in by_proc.items():
    for r in rs:
        if r['type'] == 'exit':
            prev = [x for x in by_proc.get((d, p - 1), []) if x['type'] == 'start']
            g = group(prev[0]['version']) if prev else None
            ex[(g, r['kind'])] += 1
for k, v in sorted(ex.items(), key=str): print(' ', k, v)
