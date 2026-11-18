// Throwaway spike (ticket 17): cold start and memory of the JVM child under different flags,
// without Electron (no tokens needed: the default client mix resolves without one).
//   node bench-start.js <java> <runs>
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const JAR = process.env.JAR || path.join(__dirname, '..', 'build/libs/yt-jvm-spike.jar');
const JAVA = process.argv[2];
const RUNS = Number(process.argv[3] || 5);

const FLAGS = {
  default: [],
  tuned: ['-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-Xss512k', '-Xmx128m', '-XX:MaxHeapFreeRatio=20', '-XX:MinHeapFreeRatio=10'],
};

function mem(pid) {
  if (process.platform === 'linux') {
    const s = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
    return +(Number(s.match(/VmRSS:\s+(\d+)/)[1]) / 1024).toFixed(1);
  }
  const out = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).WorkingSet64`]).toString();
  return +(Number(out) / 1048576).toFixed(1);
}

async function once(flags) {
  const t0 = performance.now();
  const p = spawn(JAVA, [...flags, '-jar', JAR], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, SPIKE_NO_TOKENS: '1' } });
  const lines = readline.createInterface({ input: p.stdout });
  // Replies are matched by id; the ready event has none.
  const pending = new Map();
  let onReady;
  const readyLine = new Promise((r) => (onReady = r));
  lines.on('line', (l) => {
    const msg = JSON.parse(l);
    if (msg.event === 'ready') return onReady(msg);
    const w = pending.get(msg.id);
    if (w) { pending.delete(msg.id); w(msg); }
  });
  let stalls = 0;
  const call = (id, method, params) => new Promise((resolve) => {
    // A reply that doesn't come in 30 s counts as a stall, so one bad request can't hang the run.
    const timer = setTimeout(() => { pending.delete(id); stalls++; resolve({ error: 'stall' }); }, 30000);
    pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    p.stdin.write(JSON.stringify({ id, method, params }) + '\n');
  });
  await readyLine;
  const ready = performance.now() - t0;
  const r1 = await call(1, 'search', { query: 'daft punk one more time' });
  const firstSearch = performance.now() - t0;
  if (!r1.result) throw new Error('search failed');
  await new Promise((r) => setTimeout(r, 1000));
  const rest = mem(p.pid);
  const t1 = performance.now();
  await call(2, 'search', { query: 'caetano veloso' });
  const warmSearch = performance.now() - t1;
  const search = mem(p.pid);
  const t2 = performance.now();
  const r3 = await call(3, 'resolve', { videoId: 'fa5IWHDbftI', probe: 'false' });
  const resolve = performance.now() - t2;
  for (let i = 0; i < 10; i++) await call(10 + i, 'search', { query: ['bossa nova', 'jazz', 'rock', 'samba', 'mpb'][i % 5] + ' ' + i });
  const after = mem(p.pid);
  p.stdin.end();
  await new Promise((r) => p.on('exit', r));
  return { stalls, ready, firstSearch, warmSearch, resolve, resolveOk: !!r3.result, restMb: rest, afterSearchMb: search, after10Mb: after };
}

(async () => {
  for (const [name, flags] of Object.entries(FLAGS).filter(([n]) => !process.env.ONLY || n === process.env.ONLY)) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) runs.push(await once(flags));
    const med = (k) => { const v = runs.map((r) => r[k]).sort((a, b) => a - b); return Math.round(v[Math.floor(v.length / 2)]); };
    console.log(name, JSON.stringify({
      runs: RUNS, readyMs: med('ready'), firstSearchMs: med('firstSearch'), warmSearchMs: med('warmSearch'),
      firstResolveMs: med('resolve'), resolveOk: runs.every((r) => r.resolveOk),
      stalls: runs.reduce((a, r) => a + r.stalls, 0), idleAfterFirstSearchMb: med('restMb'), afterSecondSearchMb: med('afterSearchMb'), afterResolveAnd10SearchesMb: med('after10Mb'),
    }));
  }
})();
