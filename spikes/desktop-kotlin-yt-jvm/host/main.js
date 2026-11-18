// Throwaway spike (ticket 17): Electron's main process starts the JVM YT client as a child process,
// talks JSON lines over its stdio, and mints proof-of-origin tokens for it in a hidden window
// running the phone's BotGuard page (wave_po_token.html). Also the sign-in window.
//
//   SPIKE_MODE=bench   cold start, searches, stream lookups with tokens, memory   (default)
//   SPIKE_MODE=signin  a visible Google sign-in window; hands the session to the JVM
//
// JAVA: the java executable (default: ../runtime/bin/java, the jlink image). Prints no secret:
// no cookie, no token, no stream address, no account name.

const { app, BrowserWindow, net, session } = require('electron');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const ROOT = path.join(__dirname, '..');
const PAGE = path.join(ROOT, '..', '..', 'apps/mobile/modules/wave-native/android/src/main/assets/wave_po_token.html');
const JAR = process.env.JAR || path.join(ROOT, 'build/libs/yt-jvm-spike.jar');
const JAVA = process.env.JAVA || path.join(ROOT, 'runtime/bin', process.platform === 'win32' ? 'java.exe' : 'java');
const MODE = process.env.SPIKE_MODE || 'bench';

// Keep the spike's cookies out of the repo and out of the owner's normal Electron profile.
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'wave-yt-spike-')));

const log = (...a) => console.log('[host]', ...a);

// ---- The JVM child ---------------------------------------------------------------------------

class Jvm {
  constructor(minter) {
    this.minter = minter;
    this.nextId = 1;
    this.pending = new Map();
    this.t0 = performance.now();
    const args = ['-XX:+UseSerialGC', '-Xss512k', '-XX:TieredStopAtLevel=1', '-Xshare:auto', '-Xmx256m', '-jar', JAR];
    if (process.env.JVM_ARGS) args.splice(0, args.length - 2, ...process.env.JVM_ARGS.split(' ').filter(Boolean));
    this.proc = spawn(JAVA, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc.stderr.on('data', (d) => {
      const s = String(d).trim();
      if (s && !s.startsWith('SLF4J')) log('jvm:', s);
    });
    this.ready = new Promise((resolve) => (this.onReady = resolve));
    readline.createInterface({ input: this.proc.stdout }).on('line', (line) => this.onLine(JSON.parse(line)));
  }

  onLine(msg) {
    if (msg.event === 'ready') return this.onReady({ ...msg, spawnToReadyMs: Math.round(performance.now() - this.t0) });
    if (msg.method === 'poToken') return this.answerToken(msg);
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    msg.error ? p.reject(Object.assign(new Error(msg.error.message), { code: msg.error.code })) : p.resolve(msg.result);
  }

  async answerToken(msg) {
    try {
      const tokens = [];
      for (const id of msg.params.identifiers) tokens.push(await this.minter.mint(id, msg.params.identifiers[0]));
      this.write({ id: msg.id, result: { tokens } });
    } catch (e) {
      log('token failed:', e.message.slice(0, 120));
      this.write({ id: msg.id, error: { code: 'NO_TOKEN', message: 'no token' } });
    }
  }

  write(obj) {
    this.proc.stdin.write(JSON.stringify(obj) + '\n');
  }

  call(method, params) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.write({ id, method, params });
    });
  }

  memory() {
    const pid = this.proc.pid;
    if (process.platform === 'linux') {
      const s = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
      const kb = (k) => Number((s.match(new RegExp(`${k}:\\s+(\\d+)`)) || [])[1] || 0);
      return { rssMb: +(kb('VmRSS') / 1024).toFixed(1), privateMb: +((kb('RssAnon')) / 1024).toFixed(1) };
    }
    const out = execFileSync('powershell', ['-NoProfile', '-Command', `$p=Get-Process -Id ${pid}; "$($p.WorkingSet64) $($p.PrivateMemorySize64)"`]).toString().trim();
    const [ws, priv] = out.split(' ').map(Number);
    return { rssMb: +(ws / 1048576).toFixed(1), privateMb: +(priv / 1048576).toFixed(1) };
  }
}

// ---- Proof-of-origin tokens: the desktop twin of YtPoTokenWebView -----------------------------

const CREATE_URL = 'https://www.youtube.com/api/jnn/v1/Create';
const GENERATE_IT_URL = 'https://www.youtube.com/api/jnn/v1/GenerateIT';
// BotGuard's public web key and request key, as YouTube's web player sends them (as the phone).
const GOOGLE_API_KEY = 'AIzaSyDyT5W0Jh49F30Pqqtyfdf7pDLFKLJoAnw';
const REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo';

function ytBase64(text) {
  const s = text.replace(/-/g, '+').replace(/_/g, '/').replace(/\./g, '=').replace(/=+$/, '');
  return Buffer.from(s + '='.repeat((4 - (s.length % 4)) % 4), 'base64');
}

/** YtBotGuard.challengeJson, in JS. */
function challengeJson(raw) {
  const outer = JSON.parse(raw);
  const challenge = typeof outer[1] === 'string'
    ? JSON.parse(Buffer.from(ytBase64(outer[1]).map((b) => (b + 97) & 0xff)).toString('utf8'))
    : outer[0];
  const first = (e) => (Array.isArray(e) ? e.find((x) => typeof x === 'string') ?? null : null);
  return {
    messageId: challenge[0],
    interpreterJavascript: {
      privateDoNotAccessOrElseSafeScriptWrappedValue: first(challenge[1]),
      privateDoNotAccessOrElseTrustedResourceUrlWrappedValue: first(challenge[2]),
    },
    interpreterHash: challenge[3],
    program: challenge[4],
    globalName: challenge[5],
    clientExperimentsStateBlob: challenge[7],
  };
}

const u8 = (buf) => `new Uint8Array([${[...buf].join(',')}])`;

class Minter {
  constructor() {
    this.win = null;
    this.forVisitor = null;
    this.expiresAt = 0;
    this.setups = [];
    this.mints = [];
  }

  async post(url, body) {
    const r = await net.fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json+protobuf',
        'x-goog-api-key': GOOGLE_API_KEY,
        'x-user-agent': 'grpc-web-javascript/0.1',
      },
      body,
      session: session.fromPartition('potoken'),
    });
    if (!r.ok) throw new Error(`BotGuard answered ${r.status}`);
    return r.text();
  }

  async setUp(visitorData) {
    const t0 = performance.now();
    this.win?.destroy();
    this.win = new BrowserWindow({
      show: false,
      webPreferences: { partition: 'potoken', sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    // The page loads nothing itself; it is served as if from www.youtube.com, as on the phone.
    const html = fs.readFileSync(PAGE, 'utf8');
    await this.win.loadURL(`data:text/html;base64,${Buffer.from(html).toString('base64')}`, {
      baseURLForDataURL: 'https://www.youtube.com/',
    });
    const js = (code) => this.win.webContents.executeJavaScript(code, true);
    const challenge = challengeJson(await this.post(CREATE_URL, JSON.stringify([REQUEST_KEY])));
    const botguardResponse = await js(
      `runBotGuard(${JSON.stringify(challenge)}).then(function (r) { window.webPoSignalOutput = r.webPoSignalOutput; return r.botguardResponse })`,
    );
    const it = JSON.parse(await this.post(GENERATE_IT_URL, JSON.stringify([REQUEST_KEY, botguardResponse])));
    this.expiresAt = Date.now() + Math.max(0, it[1] - 600) * 1000;
    await js(`createPoTokenMinter(window.webPoSignalOutput, ${u8(ytBase64(it[0]))}).then(function () { return true })`);
    this.forVisitor = visitorData;
    this.setups.push(Math.round(performance.now() - t0));
  }

  async mint(identifier, visitorData) {
    if (!this.win || this.win.isDestroyed() || Date.now() >= this.expiresAt || this.forVisitor !== visitorData) {
      await this.setUp(visitorData);
    }
    const t0 = performance.now();
    const bytes = await this.win.webContents.executeJavaScript(
      `obtainPoToken(${u8(Buffer.from(identifier))}).then(function (t) { return Array.from(t) })`,
      true,
    );
    this.mints.push(Math.round(performance.now() - t0));
    // As YtBotGuard.tokenFromBytes: URL-safe base64, padded.
    return Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  }
}

// ---- Modes -----------------------------------------------------------------------------------

async function bench() {
  const minter = new Minter();
  const jvm = new Jvm(minter);
  const ready = await jvm.ready;
  const out = { ready };
  await new Promise((r) => setTimeout(r, 1500));
  out.memAtRest = jvm.memory();
  const searches = ['daft punk one more time', 'caetano veloso sozinho', 'radiohead weird fishes'];
  out.search = [];
  for (const q of searches) {
    const t0 = performance.now();
    const r = await jvm.call('search', { query: q });
    out.search.push({ q, ms: Math.round(performance.now() - t0), songs: r.count, first: r.songs[0] && `${r.songs[0].artists} - ${r.songs[0].title}` });
  }
  out.memAfterSearch = jvm.memory();
  out.resolve = [];
  const ids = ['fa5IWHDbftI', 'wU26xVT_vBU', 'TPE9uSFFxrI'];
  for (const [i, videoId] of ids.entries()) {
    const t0 = performance.now();
    try {
      const r = await jvm.call('resolve', { videoId, preferM4a: String(i === 1) });
      out.resolve.push({ videoId, ms: Math.round(performance.now() - t0), ...r });
    } catch (e) {
      out.resolve.push({ videoId, ms: Math.round(performance.now() - t0), error: e.code, message: e.message });
    }
  }
  // The web client only: the path that needs a proof-of-origin token from the hidden window.
  for (const videoId of ['fa5IWHDbftI', 'TPE9uSFFxrI']) {
    const t0 = performance.now();
    try {
      const r = await jvm.call('resolve', { videoId, webOnly: 'true' });
      out.resolve.push({ videoId, webOnly: true, ms: Math.round(performance.now() - t0), ...r });
    } catch (e) {
      out.resolve.push({ videoId, webOnly: true, ms: Math.round(performance.now() - t0), error: e.code, message: e.message });
    }
  }
  out.memAfterResolve = jvm.memory();
  out.jvmHeap = await jvm.call('memory');
  out.tokens = { setupsMs: minter.setups, mintsMs: minter.mints };
  out.electronProcesses = app.getAppMetrics().map((m) => ({ type: m.type, workingSetMb: +(m.memory.workingSetSize / 1024).toFixed(1) }));
  console.log(JSON.stringify(out, null, 2));
  jvm.proc.stdin.end();
  app.quit();
}

const SIGN_IN_URL = 'https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmusic.youtube.com';
// YtSignInPage.CONFIG_SCRIPT
const CONFIG_SCRIPT =
  '(function(){var c=(window.yt&&window.yt.config_)||{};' +
  'return JSON.stringify({dataSyncId:c.DATASYNC_ID||null,sessionIndex:String(c.SESSION_INDEX||0)});})()';

async function signIn() {
  const jvm = new Jvm(new Minter());
  await jvm.ready;
  const part = session.fromPartition('signin'); // in-memory: gone when the spike quits
  // Google turns away sign-ins from browsers that say they're embedded; present as Chrome.
  const ua = part.getUserAgent().replace(/ Electron\/\S+/, '').replace(/ yt-jvm-spike-host\/\S+/, '');
  part.setUserAgent(ua);
  const win = new BrowserWindow({ width: 480, height: 720, webPreferences: { partition: 'signin', sandbox: true } });
  log('sign in in the window; it closes itself on YouTube Music');
  let done = false;
  win.webContents.on('did-navigate', async (_e, url) => {
    log('page:', new URL(url).host);
    if (done || new URL(url).host !== 'music.youtube.com') return;
    const cookies = await part.cookies.get({ url: 'https://music.youtube.com' });
    if (!cookies.some((c) => ['SAPISID', '__Secure-3PAPISID', '__Secure-1PAPISID'].includes(c.name))) return;
    done = true;
    await new Promise((r) => setTimeout(r, 1500)); // let ytcfg load
    const config = JSON.stringify(await win.webContents.executeJavaScript(CONFIG_SCRIPT));
    const cookie = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const result = await jvm.call('signIn', { cookie, config });
    log('JVM sign-in result:', JSON.stringify(result));
    // Signed in: a lookup as the account, to show the session carries through.
    const t0 = performance.now();
    try {
      const r = await jvm.call('resolve', { videoId: 'fa5IWHDbftI' });
      log('signed-in lookup:', JSON.stringify({ ms: Math.round(performance.now() - t0), client: r.client, itag: r.itag, probeStatus: r.probeStatus }));
    } catch (e) {
      log('signed-in lookup failed:', e.code);
    }
    win.destroy();
    jvm.proc.stdin.end();
    app.quit();
  });
  win.loadURL(SIGN_IN_URL);
}

app.whenReady().then(() => (MODE === 'signin' ? signIn() : bench())).catch((e) => {
  console.error(e);
  app.exit(1);
});
app.on('window-all-closed', () => {});
