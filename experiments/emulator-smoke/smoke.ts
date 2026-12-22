// The smoke check of #2598, an experiment that never merges. On a booted, disposable emulator:
// installs the previous release, gives it a small Library, opens it, updates to the candidate,
// opens that, taps each tab and Settings, and looks for crashes, freezes and JavaScript errors.
//   node smoke.ts --prev <apk> --candidate <apk> --seed <dir> --out <dir>
// No step is retried: a tap is sent once, and what it did is read from the UI hierarchy.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const PKG = "dev.leoperez.wave";
const DATABASE = `/data/data/${PKG}/files/SQLite`;
const OPEN_MS = 60_000;
const TAP_MS = 15_000;
/** How long the candidate stays open after the last tap before the logs are read. */
const SETTLE_MS = 5_000;

const { values } = parseArgs({
  options: {
    prev: { type: "string" },
    candidate: { type: "string" },
    seed: { type: "string" },
    out: { type: "string" },
  },
});
const option = (name: keyof typeof values): string => {
  const value = values[name];
  if (value === undefined) throw new Error(`Missing --${name}`);
  return value;
};
const out = option("out");
mkdirSync(out, { recursive: true });

const adb = (...args: string[]): string =>
  execFileSync("adb", args, {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    timeout: 300_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
/** A shell command's output, whatever its exit code. */
const shell = (command: string): string => adb("shell", `${command}; true`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const started = Date.now();
const steps: { name: string; seconds: number }[] = [];
const failures: string[] = [];
let current = "start";
const step = async <T>(name: string, run: () => T | Promise<T>): Promise<T> => {
  current = name;
  const from = Date.now();
  try {
    return await run();
  } finally {
    const seconds = Math.round((Date.now() - from) / 100) / 10;
    steps.push({ name, seconds });
    console.log(`[${((Date.now() - started) / 1000).toFixed(0)} s] ${name}: ${seconds} s`);
  }
};

// --- What is on screen ---------------------------------------------------------------------

interface Node {
  readonly label: string;
  readonly text: string;
  readonly selected: boolean;
  readonly pkg: string;
  readonly className: string;
  readonly x: number;
  readonly y: number;
}
const decode = (value: string): string =>
  value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&");

let lastXml = "";
/** The hierarchy now, or null when uiautomator couldn't read a settled one. */
const readScreen = (): Node[] | null => {
  const remote = "/data/local/tmp/smoke.xml";
  const xml = shell(
    `rm -f ${remote}; uiautomator dump ${remote} >/dev/null 2>&1; cat ${remote} 2>/dev/null`,
  );
  if (!xml.includes("<node")) return null;
  lastXml = xml;
  return Array.from(xml.matchAll(/<node\b[^>]*>/g)).flatMap(([node]) => {
    const attribute = (name: string) =>
      decode(new RegExp(` ${name}="([^"]*)"`).exec(node)?.[1] ?? "");
    const bounds = /bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/.exec(node);
    if (bounds === null) return [];
    const [left, top, right, bottom] = bounds.slice(1).map(Number) as [
      number,
      number,
      number,
      number,
    ];
    if (right <= left || bottom <= top) return [];
    return [
      {
        label: attribute("content-desc"),
        text: attribute("text"),
        selected: attribute("selected") === "true",
        pkg: attribute("package"),
        className: attribute("class"),
        x: Math.round((left + right) / 2),
        y: Math.round((top + bottom) / 2),
      },
    ];
  });
};

const TABS = ["Home", "Library", "Playlists", "Artists", "Search"] as const;
type Tab = (typeof TABS)[number];
/** The tab bar's node: the lowest one so labelled, since a page's title can repeat the name. */
const tabNode = (nodes: readonly Node[], tab: Tab): Node | undefined =>
  nodes.filter((node) => node.label === tab).sort((a, b) => b.y - a.y)[0];
const selectedTab = (nodes: readonly Node[]): Tab | undefined => {
  const selected = TABS.filter((tab) => tabNode(nodes, tab)?.selected);
  return selected.length === 1 ? selected[0] : undefined;
};
const shows = (nodes: readonly Node[], pattern: RegExp): boolean =>
  nodes.some((node) => pattern.test(node.label) || pattern.test(node.text));
/** Everything written on Wave's screen but the tab bar's own labels: what a tap has to change. */
const content = (nodes: readonly Node[]): string =>
  nodes
    .filter((node) => node.pkg === PKG && !(TABS as readonly string[]).includes(node.label))
    .map((node) => `${node.label}|${node.text}`)
    .filter((line) => line !== "|")
    .sort()
    .join("\n");

const keepScreen = (name: string): void => {
  writeFileSync(join(out, `${name}.xml`), lastXml);
  try {
    writeFileSync(
      join(out, `${name}.png`),
      execFileSync("adb", ["exec-out", "screencap", "-p"], {
        maxBuffer: 64 * 1024 * 1024,
        timeout: 60_000,
      }),
    );
  } catch (error) {
    console.log(`No screenshot of ${name}: ${String(error)}`);
  }
};

/** Reads the screen until [done] or [limitMs] passes. Throws with what was missing. */
const waitFor = async (
  what: string,
  limitMs: number,
  done: (nodes: readonly Node[]) => boolean,
): Promise<Node[]> => {
  const until = Date.now() + limitMs;
  let unread = 0;
  for (;;) {
    const nodes = readScreen();
    if (nodes === null) unread += 1;
    else if (done(nodes)) return nodes;
    if (pid() === "") throw new Error(`Wave isn't running; expected ${what}`);
    if (Date.now() > until)
      throw new Error(
        `No ${what} after ${limitMs / 1000} s (${unread} reads of the screen gave nothing)`,
      );
    await sleep(300);
  }
};

const pid = (): string => shell(`pidof ${PKG}`).trim();

// --- The app -------------------------------------------------------------------------------

/** What each tab has to show besides being selected. */
const LANDMARK = JSON.parse(
  readFileSync(new URL("landmarks.json", import.meta.url), "utf8"),
) as Record<Tab | "Settings", string>;
const onTab = (tab: Tab) => (nodes: readonly Node[]) =>
  selectedTab(nodes) === tab && shows(nodes, new RegExp(LANDMARK[tab]));

const open = async (limitMs: number): Promise<Node[]> => {
  console.log(shell(`am start -W -n ${PKG}/.MainActivity`).trim());
  return waitFor("Home with its tab bar", limitMs, onTab("Home"));
};

const seed = (): void => {
  const dir = option("seed");
  shell(`am force-stop ${PKG}`);
  shell("mkdir -p /storage/emulated/0/Music");
  adb("push", join(dir, "Wave Seed"), "/storage/emulated/0/Music/");
  const owner = shell(`stat -c %u /data/data/${PKG}`).trim();
  if (!/^\d+$/.test(owner)) throw new Error(`Couldn't read Wave's user: ${owner}`);
  shell(`mkdir -p ${DATABASE}`);
  adb("push", join(dir, "wave.db"), `${DATABASE}/wave.db`);
  const { settings, ownership } = JSON.parse(readFileSync(join(dir, "commands.json"), "utf8")) as {
    settings: string;
    ownership: string;
  };
  adb("shell", settings);
  // Notices Wave shows once, some time after a start: answered, as on a phone in use.
  adb(
    "shell",
    `sqlite3 ${DATABASE}/ExpoSQLiteStorage "INSERT OR REPLACE INTO storage (key,value) VALUES ('releaseDates.notice','true')"`,
  );
  adb("shell", ownership.replaceAll("OWNER", owner));
  shell(`appops set ${PKG} MANAGE_EXTERNAL_STORAGE allow`);
  shell(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
};

const install = (apk: string): void => {
  const result = adb("install", "-r", apk).trim();
  if (!/^Success$/m.test(result)) throw new Error(`Install refused: ${result}`);
};

const deviceTime = (): string => shell("date -u +%Y-%m-%dT%H:%M:%S.000Z").trim();

/** The app log's entries from [since] on, each with its continuation lines. */
const appLog = (since: string): string[] => {
  const entries: string[] = [];
  for (const line of shell(`cat /data/data/${PKG}/files/logs/wave.log`).split(/\r?\n/)) {
    if (/^\d{4}-\d\d-\d\dT[\d:.]+Z /.test(line)) entries.push(line);
    else if (entries.length > 0) entries[entries.length - 1] += `\n${line}`;
  }
  return entries.filter((entry) => entry.slice(0, 24) >= since);
};

/** Crashes, freezes and JavaScript errors since [since], from four places that each see some. */
const faults = (since: string): string[] => {
  const found: string[] = [];
  const events = shell("logcat -d -b events -v brief");
  for (const line of events.split(/\r?\n/))
    if (/am_(crash|anr)\b/.test(line) && line.includes(PKG)) found.push(line.trim().slice(0, 400));
  const main = shell("logcat -d -b main,system,crash -v threadtime");
  writeFileSync(join(out, "logcat.txt"), main);
  writeFileSync(join(out, "events.txt"), events);
  const lines = main.split(/\r?\n/);
  lines.forEach((line, at) => {
    if (/FATAL EXCEPTION/.test(line) && lines.slice(at, at + 3).some((next) => next.includes(PKG)))
      found.push(lines.slice(at, at + 6).join("\n"));
    if (/Fatal signal/.test(line) && line.includes("leoperez")) found.push(line.trim());
  });
  const exits = shell(`dumpsys activity exit-info ${PKG}`);
  writeFileSync(join(out, "exit-info.txt"), exits);
  for (const match of exits.matchAll(/reason=(\d+) \(([^)]*)\)/g))
    if (["4", "5", "6"].includes(match[1]!)) found.push(`exit reason ${match[2]}`);
  const entries = appLog(since);
  writeFileSync(join(out, "wave.log"), entries.join("\n"));
  for (const entry of entries)
    if (
      /^\S+ F /.test(entry) ||
      /^\S+ E (uncaught|rejection|react):/.test(entry) ||
      /^\S+ W freeze: .*has not responded/.test(entry)
    )
      found.push(entry.slice(0, 800));
  return found;
};

let since = "";
try {
  await step("prepare", async () => {
    // Offline, so no provider or slow network decides a run.
    shell("cmd connectivity airplane-mode enable");
    for (
      let tries = 0;
      !/Active default network: none/.test(shell("dumpsys connectivity"));
      tries += 1
    ) {
      if (tries > 30) throw new Error("The emulator stayed online");
      await sleep(500);
    }
    shell("svc power stayon true; input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard");
    // An ANR elsewhere in the system must not cover Wave. Wave's own is still in the logs.
    shell("settings put global hide_error_dialogs 1");
    shell("logcat -G 16M");
  });
  await step("install previous", () => install(option("prev")));
  await step("seed", seed);
  await step("open previous", () => open(OPEN_MS));
  keepScreen("previous");
  await step("update", () => {
    shell("input keyevent KEYCODE_HOME");
    install(option("candidate"));
    console.log(shell(`dumpsys package ${PKG} | grep -m1 versionName`).trim());
  });
  since = deviceTime();
  shell("logcat -b all -c");
  await step("open candidate", () => open(OPEN_MS));
  const first = pid();
  keepScreen("candidate");

  let screen = readScreen() ?? [];
  /** Taps [target] once and waits until the screen it should open is there and isn't the one before. */
  const tap = (
    name: string,
    target: Node | undefined,
    there: (nodes: readonly Node[]) => boolean,
  ) =>
    step(`tap ${name}`, async () => {
      if (target === undefined) throw new Error(`Nothing on screen to tap for ${name}`);
      const before = content(screen);
      shell(`input tap ${target.x} ${target.y}`);
      screen = await waitFor(
        `${name} screen after its tap`,
        TAP_MS,
        (nodes) => there(nodes) && content(nodes) !== before,
      );
      keepScreen(`tap-${name}`);
    });
  for (const tab of ["Library", "Playlists", "Artists", "Home"] as const)
    await tap(tab, tabNode(screen, tab), onTab(tab));
  // A control on the page, not in the bar: the bar's taps take a path of their own.
  await tap(
    "Settings",
    screen.find((node) => node.label === "Settings"),
    (nodes) => shows(nodes, new RegExp(LANDMARK.Settings)),
  );
  await step("back to Home", async () => {
    shell("input keyevent KEYCODE_BACK");
    screen = await waitFor("Home after Back", TAP_MS, onTab("Home"));
  });
  // Last: it opens the keyboard over the tab bar, which the hierarchy doesn't show.
  await tap("Search", tabNode(screen, "Search"), onTab("Search"));
  await sleep(SETTLE_MS);
  if (pid() !== first) failures.push(`Wave restarted: process ${first} became ${pid() || "none"}`);
} catch (error) {
  failures.push(`${current}: ${error instanceof Error ? error.message : String(error)}`);
  try {
    keepScreen("failure");
  } catch {}
}
try {
  failures.push(...faults(since));
} catch (error) {
  failures.push(`reading the logs: ${String(error)}`);
}
const seconds = Math.round((Date.now() - started) / 1000);
writeFileSync(
  join(out, "result.json"),
  JSON.stringify({ ok: failures.length === 0, seconds, steps, failures }, null, 2),
);
console.log(
  failures.length === 0 ? `PASS in ${seconds} s` : `FAIL in ${seconds} s\n${failures.join("\n")}`,
);
process.exitCode = failures.length === 0 ? 0 : 1;
