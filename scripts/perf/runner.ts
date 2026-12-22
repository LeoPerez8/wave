// Plays the scenarios on a phone through adb and writes each measurement to the results
// file as it is taken (docs/performance/README.md, "Results file"). Everything the
// runner asks of the phone goes through `Device`, so a simulated phone (fakeDevice.ts)
// runs the same code for a dry run.
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

import {
  GLASS_PROBE_EXTRA,
  PERF_FLUSH_QUIET_MS,
  parsePerfLog,
  type GlassProbe,
  type PerfFlush,
} from "../../packages/core/src/index.ts";
import {
  findNode,
  parseAmStart,
  RESOLVE_LAUNCHER,
  launcherTarget as resolveLauncherTarget,
  parseCompilation,
  parseDensity,
  parseGetprop,
  parseGfxinfo,
  parseMeminfo,
  parsePackage,
  parseRefreshRate,
  parseThermalStatus,
  parseThreadCpu,
  parseThreadSwitches,
  parseWmSize,
  threadCpuCommand,
  threadSwitchesCommand,
  type AmStart,
  type Target,
} from "./device.ts";
import { compileWithBaseline, readProfileState } from "./profileDevice.ts";
import {
  stepMetrics,
  threadWakeups,
  threadWork,
  lessIdle,
  elapsedMs,
  type Quiet,
  type StepRecord,
  type ThreadWork,
  type Wakeups,
} from "./metrics.ts";
import {
  catalogueIds,
  lanOnlyCommand,
  PARTY_TARGETS,
  parsePartyAddress,
  parseWifiNetwork,
  partyFetchCommand,
  partyRequest,
  pillLabel,
  requestBody,
  type PartyAddress,
} from "./party.ts";
import {
  findScenario,
  localTarget,
  type Locale,
  type Action,
  type Scenario,
  type ScenarioConfig,
  type Step,
  type Variant,
} from "./scenarios.ts";

/** The phone, as the runner reaches it. */
export interface Device {
  readonly serial: string;
  /** Runs [command] in the phone's shell, with [input] on its stdin; resolves its stdout. */
  shell(command: string, input?: string): Promise<string>;
  pull(remote: string, local: string): Promise<void>;
  sleep(ms: number): Promise<void>;
}

export interface RunOptions {
  readonly package: string;
  readonly label: string;
  readonly scenarios: readonly string[];
  readonly variants: readonly Variant[];
  /** Overrides every scenario's iteration count. */
  readonly iterations?: number;
  readonly config: ScenarioConfig;
  readonly importLink: string | null;
  /** Quiet time before each measured window, so it starts from a still screen. */
  readonly settleMs: number;
  /** How long a measured window stays open, unless its step says otherwise. */
  readonly windowMs: number;
  /** Time a fresh launch gets to finish its startup work before a scenario starts. */
  readonly launchSettleMs: number;
  /** Idle time before memory is read at the end of a scenario. */
  readonly memoryIdleMs: number;
  /** How much longer than the app's quiet time to wait for its flush. */
  readonly flushTimeoutMs: number;
  /** The APK's commit, when the build doesn't say (a perf build reports its own). */
  readonly commit: string | null;
  /** The repo's commit the runner itself ran from. */
  readonly runnerCommit: string | null;
  /** The APK file installed for this run (`--apk`), with its SHA-256. */
  readonly apkFile: { readonly path: string; readonly sha256: string } | null;
  /** Values recorded as given (`--meta key=value`): Library size on a non-perf build, notes. */
  readonly manual: Readonly<Record<string, string>>;
  /**
   * Puts this ART compiler filter on the APK before running (`cmd package compile -m`), or,
   * for `baseline`, compiles it with only the profile the APK ships (#317).
   */
  readonly compile: string | null;
  /**
   * Launches Wave with this glass probe (#316), so its glass drops the layers the
   * probe names. Needs a perf build, which reports the probe it applied.
   */
  readonly glass: GlassProbe | null;
  /**
   * Plays the saved queue before each scenario's steps (Now Playing's Play, then the sheet
   * closed), so they run with a song playing, as on the owner's phones (#1559). Scenarios that
   * play themselves (the soaks) or launch in their steps are left as they are.
   */
  readonly playing?: boolean;
  /** Records a Perfetto trace of each scenario into this folder. */
  readonly perfetto: { readonly dir: string; readonly config: string } | null;
  /**
   * Before each touch, waits until Wave's process is idle (under [QUIET_MS_PER_S] of CPU a second,
   * at most [QUIET_TIMEOUT_MS]), so launch and background work don't count as the touch's work
   * (`perf.ts ab`, #2258).
   */
  readonly quietBeforeTouch?: boolean;
  /**
   * CPU a second, in ms, under which that wait calls Wave idle; [QUIET_MS_PER_S] when unset. A perf
   * build's own idle rate moves with the PC (about 200 ms a second measured for #2407).
   */
  readonly idleMsPerS?: number;
  /**
   * The phone holds a real user's data (the weak reference phone, #1550): Wave is never
   * killed or restarted, the phone's log is never cleared, nothing is installed or
   * compiled, and only scenarios marked `readOnly` run. A launch brings the running
   * Wave forward; perf-build marks aren't read, since logcat isn't cleared between steps.
   */
  readonly readOnly?: boolean;
  /** The language of Wave's UI on the phone, which the targets' labels follow (English when unset). */
  readonly locale?: Locale;
  readonly out: string;
  readonly dryRun: boolean;
  readonly log: (line: string) => void;
  /** The wall clock, for the run's id and timestamps. */
  readonly now: () => Date;
}

/**
 * The measured iterations after which memory is read, [samples] of them spread
 * evenly from 0 (before the first) to [iterations] (after the last). Fewer when
 * there are fewer iterations than samples.
 */
const memorySampleIterations = (samples: number | undefined, iterations: number): Set<number> =>
  samples === undefined || samples < 2
    ? new Set([iterations])
    : new Set(
        Array.from({ length: samples }, (_, k) => Math.round((k * iterations) / (samples - 1))),
      );

/** Now Playing opened on the saved queue, Play, and the sheet closed: `--playing`. */
const PLAY_SAVED_QUEUE: readonly Action[] = [
  { kind: "tap", target: { descPrefix: "Now playing:" } },
  { kind: "tap", target: { desc: "Play" } },
  { kind: "tap", target: { desc: "Close Now Playing" } },
];

/** Whether [action] starts the music itself. */
const playsMusic = (action: Action): boolean =>
  action.kind === "tap" && "desc" in action.target && action.target.desc === "Play";

/** Thrown when a scenario can't go on; the runner records it and moves to the next. */
class ScenarioError extends Error {}

const quote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`;

/** The perf log's lines, message only. console.log reaches logcat as ReactNativeJS. */
const LOGCAT = "logcat -d -v raw -s ReactNativeJS:V";
const UI_DUMP = "/sdcard/wave-perf-ui.xml";
const POLL_MS = 500;
/** Under this much CPU a second, summed over Wave's threads, Wave counts as idle before a touch. */
const QUIET_MS_PER_S = 150;
/** How long a touch waits for Wave to go idle before it's played anyway, and flagged. */
const QUIET_TIMEOUT_MS = 30_000;
const QUIET_POLL_MS = 1000;
/** How many polls the quiet span covers. */
const QUIET_SPAN_POLLS = 3;

/**
 * How long a touch's target may take to show up. The idle wait before a touch covers a slow
 * launch; with no idle wait (--during-work), Home can still be drawing its tabs (#2467).
 */
const FIND_ATTEMPTS = 3;
const FIND_ATTEMPTS_WITHOUT_IDLE_WAIT = 30;

/** How many times a read-only run plays a step another app keeps getting into. */
const STEP_ATTEMPTS = 3;

const tapCommand = ({ x, y }: { x: number; y: number }): string => `input tap ${x} ${y}`;

const ms = (value: number | null): string => (value === null ? "-" : `${value} ms`);

const touches = (action: Action): boolean =>
  action.kind === "tap" ||
  action.kind === "taps" ||
  action.kind === "drag" ||
  action.kind === "edgeDrag" ||
  action.kind === "hold" ||
  action.kind === "fling";

/** A swipe this quick lets the list fling on after the finger lifts. */
const FLING_MS = 120;

/** How many moves an edge drag takes to reach the edge, so the list sees a drag, not a jump. */
const EDGE_DRAG_MOVES = 6;

/**
 * An `edgeDrag`'s shell command: the finger down at [from] (px), moved straight down in
 * [EDGE_DRAG_MOVES] steps to [edgeDp] dp above the bottom of a [height] px screen ([scale] px a
 * dp), held there [holdMs], then lifted. One shell, so the hold is timed on the phone.
 */
export const edgeDragCommand = (
  from: { readonly x: number; readonly y: number },
  height: number,
  scale: number,
  edgeDp: number,
  holdMs: number,
): string => {
  const toY = Math.round(height - edgeDp * scale);
  const moves = Array.from({ length: EDGE_DRAG_MOVES }, (_, i) => {
    const y = Math.round(from.y + ((toY - from.y) * (i + 1)) / EDGE_DRAG_MOVES);
    return `input motionevent MOVE ${from.x} ${y}`;
  });
  return [
    `input motionevent DOWN ${from.x} ${from.y}`,
    "sleep 0.45", // Let the 350 ms drag-select hold activate before moving.
    ...moves,
    `sleep ${holdMs / 1000}`,
    `input motionevent UP ${from.x} ${toY}`,
  ].join("; ");
};

/** Several flushes as one: their entries in order, their renders added up, the last meta. */
const merge = (flushes: readonly PerfFlush[]): PerfFlush | null => {
  const last = flushes[flushes.length - 1];
  if (last === undefined) return null;
  const renders: Record<string, number> = {};
  for (const flush of flushes)
    for (const [component, count] of Object.entries(flush.renders))
      renders[component] = (renders[component] ?? 0) + count;
  return {
    tag: flushes.map((flush) => flush.tag).join("+"),
    meta: last.meta,
    entries: flushes.flatMap((flush) => flush.entries),
    renders,
    dropped: flushes.reduce((sum, flush) => sum + flush.dropped, 0),
    complete: flushes.every((flush) => flush.complete),
  };
};

export const runPerf = async (
  device: Device,
  options: RunOptions,
): Promise<{ run: string; out: string }> => {
  const { package: pkg, log } = options;
  if (options.readOnly === true) {
    if (options.compile !== null)
      throw new Error("A read-only run doesn't compile the APK: drop --compile.");
    if (options.glass !== null)
      throw new Error(
        "A read-only run takes no glass probe (it needs a perf build): drop --glass.",
      );
    if (options.playing === true)
      throw new Error("A read-only run plays no music (a play is counted): drop --playing.");
    const writing = options.scenarios.filter((name) => findScenario(name)?.readOnly !== true);
    if (writing.length > 0)
      throw new Error(
        `A read-only run plays only scenarios that change nothing Wave holds; not ${writing.join(", ")}.`,
      );
  }
  const startedAt = options.now();
  const run = `${options.label}-${startedAt.toISOString().replace(/[:.]/g, "-")}`;
  mkdirSync(dirname(options.out), { recursive: true });
  const write = (record: object): void =>
    appendFileSync(options.out, `${JSON.stringify(record)}\n`);
  const shell = (command: string, input?: string): Promise<string> => device.shell(command, input);
  const readOnly = options.readOnly === true;
  /** Empties the phone's log so the next read holds only what follows; never on a read-only run. */
  const clearLog = async (): Promise<void> => {
    if (!readOnly) await shell("logcat -c");
  };
  const targets = new Map<string, { x: number; y: number }>();
  let screen: { width: number; height: number } | null = null;
  // Until the first launch shows whether the app writes a perf log.
  let perfBuild = false;

  // ---------------------------------------------------------------------------
  // Talking to the app

  /**
   * The app's flushes since logcat was last cleared, once one has arrived (one
   * holding a touch, when [touch]) or the wait ran out. A perf build flushes once
   * it has had no touch for `PERF_FLUSH_QUIET_MS`.
   */
  const collect = async (touch: boolean, waitMs: number): Promise<PerfFlush | null> => {
    let flushes: readonly PerfFlush[] = [];
    for (let waited = 0; waited <= waitMs; waited += POLL_MS) {
      flushes = parsePerfLog(await shell(LOGCAT));
      const done = flushes.some(
        (flush) =>
          flush.complete && (!touch || flush.entries.some((entry) => entry.kind === "touch")),
      );
      if (done) break;
      await device.sleep(POLL_MS);
    }
    return merge(flushes);
  };

  const flushWait = PERF_FLUSH_QUIET_MS + options.flushTimeoutMs;

  /** The glass probe on every launch intent, so a process started anew keeps it. */
  const launchExtras = options.glass === null ? "" : ` --es ${GLASS_PROBE_EXTRA} ${options.glass}`;

  let launcher: string | null = null;
  const launcherTarget = async (): Promise<string> => {
    launcher ??= resolveLauncherTarget(await shell(RESOLVE_LAUNCHER(pkg)), pkg);
    return launcher;
  };

  const launch = async (): Promise<AmStart> => {
    const target = await launcherTarget();
    if (!readOnly) await shell(`am force-stop ${pkg}`);
    await device.sleep(options.settleMs);
    await clearLog();
    const result = parseAmStart(
      await shell(
        `am start -W${readOnly ? "" : " -S"} -a android.intent.action.MAIN -c android.intent.category.LAUNCHER ${target}${launchExtras}`,
      ),
    );
    // A slow cold start (an emulator under load) outlasts am start's wait, yet Wave comes up:
    // the run goes on once it's in front, with no launch time.
    if (result.status === "timeout") {
      for (let waited = 0; waited <= options.launchSettleMs; waited += POLL_MS) {
        const top = await shell(
          "dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity'",
        );
        if (top.includes(`${pkg}/`)) {
          log(`  the launch outlasted am start's wait (${ms(result.waitTimeMs)}); Wave is up`);
          return result;
        }
        await device.sleep(POLL_MS);
      }
    }
    if (result.status !== "ok")
      throw new ScenarioError(`Couldn't launch ${pkg} (${result.status ?? "no status"}).`);
    return result;
  };

  /** The resumed activity's line, Wave's when it is in front. */
  const resumed = (): Promise<string> =>
    shell("dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity'");

  const inFront = async (): Promise<boolean> => (await resumed()).includes(`${pkg}/`);

  /**
   * On a read-only run someone may be using the phone: brings Wave back in front, as its
   * launcher icon would, when another app is (#1550).
   */
  const bringForward = async (): Promise<void> => {
    if (await inFront()) return;
    await shell(`monkey -p ${pkg} 1`);
    await device.sleep(options.settleMs);
    if (!(await inFront())) throw new ScenarioError("Couldn't bring Wave back in front.");
  };

  const ensureForeground = async (): Promise<void> => {
    if (readOnly) return bringForward();
    const activities = await resumed();
    if (!activities.includes(`${pkg}/`))
      throw new ScenarioError(
        `Wave isn't in front (${activities.trim().split("\n")[0] ?? "nothing resumed"}).`,
      );
  };

  const resolve = async (asked: Target, refresh = false): Promise<{ x: number; y: number }> => {
    const target = localTarget(asked, options.locale ?? "en");
    const key = JSON.stringify(target);
    const known = targets.get(key);
    if (!refresh && known !== undefined) return known;
    const attempts =
      options.quietBeforeTouch === false ? FIND_ATTEMPTS_WITHOUT_IDLE_WAIT : FIND_ATTEMPTS;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const xml = await shell(
        `rm -f ${UI_DUMP}; uiautomator dump ${UI_DUMP} >/dev/null 2>&1; cat ${UI_DUMP} 2>/dev/null || true`,
      );
      const found = findNode(xml, target);
      if (found !== null) {
        targets.set(key, found);
        return found;
      }
      await device.sleep(1_000);
    }
    throw new ScenarioError(`Couldn't find ${key} on screen.`);
  };

  /**
   * Home's tab tapped, where a fresh launch would start: a read-only run brings back the Wave
   * the last scenario (or its user) left, on any tab or pushed screen. A pushed screen that
   * covers the tab bar goes with the back key first.
   */
  const backToHome = async (): Promise<void> => {
    const home = localTarget({ desc: options.config.tabs[0] ?? "Home" }, options.locale ?? "en");
    for (let attempt = 0; attempt < 4; attempt++) {
      const xml = await shell(
        `rm -f ${UI_DUMP}; uiautomator dump ${UI_DUMP} >/dev/null 2>&1; cat ${UI_DUMP} 2>/dev/null || true`,
      );
      const found = findNode(xml, home);
      if (found !== null) {
        await shell(tapCommand(found));
        await device.sleep(options.settleMs);
        return;
      }
      await shell("input keyevent 4");
      await device.sleep(options.settleMs);
      await bringForward();
    }
    throw new ScenarioError(`Couldn't get back to Home (${JSON.stringify(home)}).`);
  };

  let pxPerDp: number | null = null;
  /** Pixels per dp on the phone, read once. */
  const density = async (): Promise<number> => {
    if (pxPerDp === null) {
      const dpi = parseDensity(await shell("wm density"));
      if (dpi === null) throw new ScenarioError("Couldn't read the screen density (wm density).");
      pxPerDp = dpi / 160;
    }
    return pxPerDp;
  };

  /** Finds the targets [action] taps before any window opens, so finding them is never measured. */
  const prepare = async (action: Action): Promise<string | null> => {
    switch (action.kind) {
      case "tap":
        return tapCommand(await resolve(action.target));
      case "hold": {
        const { x, y } = await resolve(action.target);
        return `input swipe ${x} ${y} ${x} ${y} ${action.durationMs}`;
      }
      case "drag": {
        const centre = await resolve(action.target);
        const scale = await density();
        const at = ({ x, y }: { x: number; y: number }): string =>
          `${Math.round(centre.x + x * scale)} ${Math.round(centre.y + y * scale)}`;
        return `input swipe ${at(action.from)} ${at(action.to)} ${action.durationMs}`;
      }
      case "edgeDrag": {
        const from = await resolve(action.target);
        screen ??= parseWmSize(await shell("wm size"));
        if (screen === null) throw new ScenarioError("Couldn't read the screen's size (wm size).");
        return edgeDragCommand(from, screen.height, await density(), action.edgeDp, action.holdMs);
      }
      case "taps": {
        const commands: string[] = [];
        for (const target of action.targets) commands.push(tapCommand(await resolve(target)));
        return commands.join("; ");
      }
      case "fling": {
        screen ??= parseWmSize(await shell("wm size"));
        if (screen === null) throw new ScenarioError("Couldn't read the screen's size (wm size).");
        const x = Math.round(screen.width / 2);
        const [low, high] = [Math.round(screen.height * 0.7), Math.round(screen.height * 0.3)];
        const [from, to] = action.direction === "up" ? [low, high] : [high, low];
        return `input swipe ${x} ${from} ${x} ${to} ${FLING_MS}`;
      }
      case "back":
        return "input keyevent 4";
      case "share":
        if (options.importLink === null) throw new ScenarioError("The fixture has no importLink.");
        return `am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT ${quote(
          options.importLink,
        )} ${pkg}`;
      case "type":
        return `input text ${quote(action.text)}`;
      case "launch":
      case "resume":
      case "idle":
      case "screenOff":
      case "party":
        return null;
    }
  };

  /** One UI dump: the screen's accessibility tree. */
  const dump = (): Promise<string> =>
    shell(
      `rm -f ${UI_DUMP}; uiautomator dump ${UI_DUMP} >/dev/null 2>&1; cat ${UI_DUMP} 2>/dev/null || true`,
    );

  /** [target] tapped where it is now, or false when [attempts] dumps a second apart didn't find it. */
  const tapIfShown = async (target: Target, attempts: number): Promise<boolean> => {
    for (let attempt = 0; attempt < attempts; attempt++) {
      const found = findNode(await dump(), localTarget(target, options.locale ?? "en"));
      if (found !== null) {
        await shell(tapCommand(found));
        await device.sleep(options.settleMs);
        return true;
      }
      await device.sleep(1_000);
    }
    return false;
  };

  /**
   * The `party` setup action (#2447): Wi-Fi on for the local network only, then a party with
   * [requests] guests' requests waiting where the build has Party Requests (`party.ts`).
   */
  const startParty = async (requests: number): Promise<void> => {
    await shell("svc wifi enable");
    let network: string | null = null;
    for (let waited = 0; network === null && waited < 30; waited++) {
      network = parseWifiNetwork(await shell("ip -4 -o addr show wlan0"));
      if (network === null) await device.sleep(1_000);
    }
    if (network === null) throw new ScenarioError("Wi-Fi didn't come up (ip addr show wlan0).");
    await shell(lanOnlyCommand(network));
    const need = async (target: Target): Promise<void> => {
      if (!(await tapIfShown(target, FIND_ATTEMPTS)))
        throw new ScenarioError(`Couldn't find ${JSON.stringify(target)} on screen.`);
    };
    await need(PARTY_TARGETS.open);
    await need(PARTY_TARGETS.menu);
    if (!(await tapIfShown(PARTY_TARGETS.entry, FIND_ATTEMPTS))) {
      // A build from before Party Requests: its menu has no entry. Leave it as it was.
      await shell("input keyevent 4");
      await device.sleep(options.settleMs);
      await need(PARTY_TARGETS.close);
      return;
    }
    // The start card reads the network every 3 s; Start does nothing until it has.
    let address: PartyAddress | null = null;
    for (let attempt = 0; address === null && attempt < 5; attempt++) {
      await device.sleep(3_000);
      await tapIfShown(PARTY_TARGETS.start, 1);
      address = parsePartyAddress(await dump());
    }
    if (address === null) throw new ScenarioError("The party didn't start (no address on screen).");
    const ids = catalogueIds(
      await shell(partyFetchCommand(address, true), partyRequest(address, "GET", "/catalogue")),
      requests,
    );
    for (const [index, id] of ids.entries())
      await shell(
        partyFetchCommand(address, false),
        partyRequest(address, "POST", "/request", requestBody(id, index)),
      );
    const pill = pillLabel(requests);
    let shown = false;
    for (let attempt = 0; !shown && attempt < 10; attempt++) {
      shown = (await dump()).includes(pill);
      if (!shown) await device.sleep(1_000);
    }
    if (!shown) throw new ScenarioError(`The party's pill never said "${pill}".`);
    await need(PARTY_TARGETS.close);
  };

  /** An action outside any window; waits until the app has flushed what it marked. */
  const unmeasured = async (action: Action): Promise<void> => {
    if (action.kind === "party") return startParty(action.requests);
    const command = await prepare(action);
    await clearLog();
    if (command !== null) await shell(command);
    await device.sleep(options.settleMs);
    if (perfBuild && touches(action)) await collect(true, flushWait);
  };

  // ---------------------------------------------------------------------------
  // The run's metadata

  const metadata = async () => {
    const props = parseGetprop(await shell("getprop"));
    const packageText = await shell(`dumpsys package ${pkg}`);
    const apk = parsePackage(packageText);
    if (apk === null) throw new Error(`${pkg} isn't installed on ${device.serial}.`);
    const setting = async (namespace: string, key: string): Promise<string | null> => {
      const value = (await shell(`settings get ${namespace} ${key}`)).trim();
      return value === "" || value === "null" ? null : value;
    };
    // A perf build's first flush, once its startup is quiet, holds the Library's size.
    await launch();
    const app = (await collect(false, options.launchSettleMs + flushWait))?.meta ?? null;
    perfBuild = app !== null && !readOnly;
    if (options.glass !== null) {
      if (!perfBuild)
        throw new Error(
          `--glass ${options.glass} needs a perf build: only a perf build reads the glass probe.`,
        );
      const applied = app?.["glass.probe"];
      if (applied !== options.glass)
        throw new Error(
          `Asked for the glass probe "${options.glass}", but Wave drew its glass as "${String(
            applied ?? "unknown",
          )}". The run wouldn't compare: check that the build has the probe (#316).`,
        );
    }
    const fromApp = (key: string): number | null => {
      const value = app?.[key];
      return typeof value === "number" ? value : null;
    };
    const manualNumber = (key: string): number | null => {
      const value = options.manual[key];
      return value === undefined || Number.isNaN(Number(value)) ? null : Number(value);
    };
    const library = (key: string): number | null =>
      fromApp(`library.${key}`) ?? manualNumber(`library.${key}`);
    return {
      apk: {
        package: pkg,
        ...apk,
        commit: (typeof app?.commit === "string" ? app.commit : null) ?? options.commit,
        file: options.apkFile,
      },
      device: {
        serial: device.serial,
        manufacturer: props["ro.product.manufacturer"] ?? null,
        model: props["ro.product.model"] ?? null,
        android: props["ro.build.version.release"] ?? null,
        sdk:
          props["ro.build.version.sdk"] === undefined
            ? null
            : Number(props["ro.build.version.sdk"]),
        fingerprint: props["ro.build.fingerprint"] ?? null,
      },
      display: {
        refreshRateHz: parseRefreshRate(await shell("dumpsys display")),
        peakRefreshRate: await setting("system", "peak_refresh_rate"),
        minRefreshRate: await setting("system", "min_refresh_rate"),
        // Samsung's Motion smoothness: 0 standard (60 Hz), 1 adaptive, 2 high.
        refreshRateMode: await setting("secure", "refresh_rate_mode"),
      },
      animationScales: {
        window: await setting("global", "window_animation_scale"),
        transition: await setting("global", "transition_animation_scale"),
        animator: await setting("global", "animator_duration_scale"),
      },
      compilation: parseCompilation(packageText),
      perfBuild,
      library: {
        tracks: library("tracks"),
        playlists: library("playlists"),
        playlistItems: library("playlistItems"),
        largestPlaylist: library("largestPlaylist"),
        playEvents: library("playEvents"),
      },
      importLink: options.importLink,
      app,
      thermalStatus: parseThermalStatus(await shell("dumpsys thermalservice")),
      manual: options.manual,
    };
  };

  // ---------------------------------------------------------------------------
  // Measuring

  const threads = async () => {
    const read = parseThreadSwitches(await shell(threadSwitchesCommand(pkg)));
    if (read.size === 0)
      throw new ScenarioError(`Couldn't read ${pkg}'s threads (is it running?).`);
    return read;
  };

  /**
   * Turns the screen off for [windowMs] and counts what woke the app's threads
   * meanwhile; then turns it on and unlocks it (a lock screen without a PIN),
   * so the app comes back to the front.
   */
  const screenOff = async (windowMs: number): Promise<Wakeups> => {
    await device.sleep(options.settleMs);
    await clearLog();
    await shell(`dumpsys gfxinfo ${pkg} reset`);
    const before = await threads();
    await shell("input keyevent KEYCODE_SLEEP");
    await device.sleep(windowMs);
    const after = await threads();
    await shell("input keyevent KEYCODE_WAKEUP");
    await shell("wm dismiss-keyguard");
    await shell(`dumpsys gfxinfo ${pkg} reset`);
    return threadWakeups(before, after, windowMs);
  };

  /**
   * Waits until Wave's threads together ran under [QUIET_MS_PER_S] a second over the last
   * [QUIET_SPAN_POLLS] polls, or gives up after [QUIET_TIMEOUT_MS]; that span's rates are the idle
   * rates taken off the touch's work. A span, not a second: Wave's idle work comes in bursts.
   * Rates and the limit go by the device's uptime, since a reading takes adb its own time; a
   * reading without it (a simulated phone) counts each poll as [QUIET_POLL_MS].
   */
  const waitQuiet = async (): Promise<Quiet> => {
    const readings = [parseThreadCpu(await shell(threadCpuCommand(pkg)))];
    // Counted in polls, the device's own sleeps, so a simulated phone waits no real time.
    for (let polls = 1; ; polls += 1) {
      await device.sleep(QUIET_POLL_MS);
      readings.push(parseThreadCpu(await shell(threadCpuCommand(pkg))));
      const span = Math.min(polls, QUIET_SPAN_POLLS);
      const from = readings[readings.length - 1 - span] ?? null;
      const to = readings.at(-1) ?? null;
      const ran = threadWork(from, to);
      const perS = 1000 / Math.max(1, elapsedMs(from, to) ?? span * QUIET_POLL_MS);
      const idle =
        ran === null
          ? null
          : {
              uiMs: ran.uiMs * perS,
              renderMs: ran.renderMs * perS,
              jsMs: ran.jsMs === null ? null : ran.jsMs * perS,
              processMs: ran.processMs * perS,
            };
      const msPerS = idle === null ? Infinity : idle.processMs;
      const waitedMs = elapsedMs(readings[0] ?? null, to) ?? polls * QUIET_POLL_MS;
      if (span === QUIET_SPAN_POLLS && msPerS < (options.idleMsPerS ?? QUIET_MS_PER_S))
        return { reached: true, waitedMs, msPerS: Math.round(msPerS), idle };
      if (waitedMs >= QUIET_TIMEOUT_MS)
        return {
          reached: false,
          waitedMs,
          msPerS: Number.isFinite(msPerS) ? Math.round(msPerS) : -1,
          idle,
        };
    }
  };

  const measure = async (
    scenario: Scenario,
    variant: Variant,
    step: Step,
    position: { iteration: number; index: number },
    recorded: boolean,
  ): Promise<boolean> => {
    const tag = `${scenario.name}/${variant}#${position.iteration}.${position.index}`;
    if (readOnly) await bringForward();
    for (const action of step.before ?? []) await unmeasured(action);
    const command = await prepare(step.action);
    let launched: AmStart | null = null;
    let wakeups: Wakeups | null = null;
    let cpuBefore: ReturnType<typeof parseThreadCpu> = null;
    let cpuBeforeAt = 0;
    let quiet: Quiet | null = null;
    if (step.action.kind === "launch") {
      launched = await launch();
    } else if (step.action.kind === "resume") {
      await shell("input keyevent 3");
      await device.sleep(step.action.awayMs ?? options.settleMs);
      await clearLog();
      launched = parseAmStart(
        await shell(
          `am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER ${await launcherTarget()}${launchExtras}`,
        ),
      );
      if (launched.status !== "ok")
        throw new ScenarioError(`Couldn't bring ${pkg} back (${launched.status ?? "no status"}).`);
    } else if (step.action.kind === "screenOff") {
      wakeups = await screenOff(step.windowMs ?? options.windowMs);
    } else {
      await device.sleep(options.settleMs);
      if (command !== null && options.quietBeforeTouch === true) quiet = await waitQuiet();
      await clearLog();
      await shell(`dumpsys gfxinfo ${pkg} reset`);
      if (command !== null) {
        cpuBefore = parseThreadCpu(await shell(threadCpuCommand(pkg)));
        cpuBeforeAt = Date.now();
        await shell(command);
      }
    }
    // A screen-off step's window was the screen off; what follows is the return.
    await device.sleep(
      step.action.kind === "screenOff" ? options.windowMs : (step.windowMs ?? options.windowMs),
    );
    const windowMs = step.windowMs ?? options.windowMs;
    const cpuAfter = cpuBefore === null ? null : parseThreadCpu(await shell(threadCpuCommand(pkg)));
    const rawWork: ThreadWork | null = threadWork(cpuBefore, cpuAfter);
    // Less the idle rate over the time between the readings: by the device's uptime, else by the
    // PC's clock (the window, by a simulated phone's clock).
    const work: ThreadWork | null =
      rawWork === null || quiet === null
        ? rawWork
        : lessIdle(
            rawWork,
            quiet,
            elapsedMs(cpuBefore, cpuAfter) ?? Math.max(windowMs, Date.now() - cpuBeforeAt),
          );
    const gfx = parseGfxinfo(await shell(`dumpsys gfxinfo ${pkg} framestats`));
    // Wait for the flush even when not recording, so this step's marks don't reach the next.
    const perf = perfBuild ? await collect(touches(step.action), flushWait) : null;
    if (readOnly && !(await inFront())) {
      log(`  ${tag} ${step.measure}: another app came in front during the step; playing it again`);
      return false;
    }
    if (step.verify) await resolve(step.verify, true);
    let skipToOpen;
    if (scenario.name === "now-playing-immediate" && step.measure === "open") {
      const events = perf?.entries.filter((e) => e.kind === "touch") ?? [];
      const skip = events[0]?.eventAt;
      const open = events[1]?.eventAt;
      const sync = perf?.entries.filter((e) => e.kind === "mark" && e.name === "queue.synced");
      const changed = sync?.[0];
      if (
        !perf?.complete ||
        events.length !== 2 ||
        skip === undefined ||
        open === undefined ||
        open - skip >= 400 ||
        sync?.length !== 1 ||
        changed?.kind !== "mark" ||
        changed.at <= skip ||
        changed.at > open
      ) {
        throw new ScenarioError("Expected one queue sync between Next and Open within 400 ms.");
      }
      skipToOpen = { tapsMs: open - skip, syncedMs: open - changed.at };
    }
    if (!recorded) return true;
    const metrics = stepMetrics({
      frames: gfx.frames,
      summary: gfx.summary,
      flush: perf,
      expect: step.expect,
      ...(step.anchor === undefined ? {} : { anchor: step.anchor }),
      from: step.from,
      ...(step.phases === undefined ? {} : { phases: step.phases }),
    });
    const meta = perf?.meta ?? {};
    const importRunning = meta["import.running"];
    const prefixed = (prefix: string): Record<string, unknown> =>
      Object.fromEntries(
        Object.entries(meta)
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, value]) => [key.slice(prefix.length), value]),
      );
    const playlistCommands =
      perf?.entries.flatMap((entry) =>
        entry.kind === "mark" && entry.name === "playlist.command" && entry.detail
          ? [JSON.parse(entry.detail)]
          : [],
      ) ?? [];
    const selected = perf?.entries.find(
      (entry) => entry.kind === "mark" && entry.name === "playlist.selected",
    );
    const interactionMarks =
      perf?.entries.flatMap((entry) =>
        entry.kind === "mark" && entry.name === "interaction" && entry.detail ? [entry.detail] : [],
      ) ?? [];
    const inputLoads =
      perf?.entries.flatMap((entry) =>
        entry.kind === "mark" && entry.name === "input.load" && entry.detail ? [entry.detail] : [],
      ) ?? [];
    // Keep both ends even when one is missing or a newer revision superseded this one.
    const viewportMarks =
      perf?.entries.flatMap((entry) =>
        entry.kind === "mark" &&
        entry.detail &&
        /^(home|playlists)\.(publish|apply)$/.test(entry.name)
          ? [{ name: entry.name, at: entry.at, detail: entry.detail }]
          : [],
      ) ?? [];
    const libraryReads = prefixed("libraryReads.");
    const libraryQueries = prefixed("libraryQueries.");
    const search = prefixed("search.");
    const listeners = prefixed("listeners.");
    const playlistWork = prefixed("playlistWork.");
    const backgroundWork = prefixed("backgroundWork.");
    const record: StepRecord & Record<string, unknown> = {
      type: "step",
      run,
      scenario: scenario.name,
      variant,
      measure: step.measure,
      iteration: position.iteration,
      index: position.index,
      ...metrics,
      ...(skipToOpen ? { skipToOpen } : {}),
      ...(step.action.kind === "tap" ? { singleTap: true } : {}),
      ...(step.action.kind === "taps" && step.anchor === "last"
        ? {
            completeBurst:
              perf?.entries.filter((e) => e.kind === "touch").length === step.action.targets.length,
          }
        : {}),
      flushComplete: perf?.complete ?? null,
      ...(launched === null
        ? {}
        : {
            launch: launched,
            appStartup: Object.fromEntries(
              Object.entries(meta).filter(([key]) => key.startsWith("startup.")),
            ),
          }),
      ...(typeof importRunning === "boolean"
        ? {
            importProgress: {
              running: importRunning,
              done: meta["import.done"] ?? null,
              total: meta["import.total"] ?? null,
              progressShown: meta["import.progressShown"] ?? null,
            },
          }
        : {}),
      // Counters since launch: compare a step's with the one before it for its reads.
      ...(playlistCommands.length === 1 &&
      selected &&
      Number.isFinite(playlistCommands[0].atMs) &&
      selected.at >= playlistCommands[0].atMs
        ? { selectionLatencyMs: selected.at - playlistCommands[0].atMs }
        : {}),
      ...(interactionMarks.length
        ? {
            interactionMarks,
            ...(options.perfetto === null
              ? {}
              : {
                  pendingFrames: gfx.frames.flatMap((f) =>
                    f.vsyncId && !f.presentation
                      ? [
                          {
                            token: f.vsyncId,
                            window: f.window,
                            completedMs: f.completedMs,
                            deadlineMs: f.deadlineMs,
                          },
                        ]
                      : [],
                  ),
                }),
            displayFrames: gfx.frames.flatMap((f) =>
              f.presentation
                ? [{ ...f.presentation, completedMs: f.completedMs, deadlineMs: f.deadlineMs }]
                : [],
            ),
          }
        : {}),
      ...(viewportMarks.length ? { viewportMarks } : {}),
      ...(inputLoads.length ? { inputLoads } : {}),
      ...(Object.keys(libraryReads).length > 0 ? { libraryReads } : {}),
      ...(Object.keys(libraryQueries).length > 0 ? { libraryQueries } : {}),
      ...(Object.keys(search).length > 0 ? { search } : {}),
      ...(Object.keys(playlistWork).length > 0 ? { playlistWork } : {}),
      // Background work's slices since launch, how long they waited, and how many a long touch forced (#315).
      ...(Object.keys(backgroundWork).length > 0 ? { backgroundWork } : {}),
      // Subscribers to the playback stores and the sheet when the step's flush was written.
      ...(Object.keys(listeners).length > 0 ? { listeners } : {}),
      // The screen-off window's wake-ups per minute, the JS thread's and the process's (#712).
      ...(wakeups === null ? {} : { wakeups }),
      // CPU time the touch cost the UI, render and JS threads, tap to window end (#2258).
      ...(work === null ? {} : { threadWork: work }),
      ...(rawWork === null || rawWork === work ? {} : { threadWorkRaw: rawWork }),
      ...(quiet === null ? {} : { quiet }),
      // Hermes's used heap in bytes at the step's flush, when it reports it (#318's growth check).
      ...(typeof meta["js.heapUsed"] === "number" ? { jsHeapUsed: meta["js.heapUsed"] } : {}),
    };
    write(record);
    log(
      `  ${tag} ${step.measure}: response ${ms(metrics.responseMs)}, first frame ${ms(
        metrics.firstFrameMs,
      )}, settle ${ms(metrics.settleMs)}, burst ${ms(metrics.burstMs)}, ` +
        `${metrics.frames.deadlineMissed}/${metrics.frames.total} frames late` +
        (work === null
          ? ""
          : `, CPU UI ${work.uiMs} / render ${work.renderMs} / JS ${work.jsMs ?? "-"} ms`) +
        (metrics.frameWork === undefined
          ? ""
          : `, frame work UI ${metrics.frameWork.uiMs} / render ${metrics.frameWork.renderMs} ms`) +
        (quiet === null
          ? ""
          : quiet.reached
            ? quiet.waitedMs > QUIET_SPAN_POLLS * QUIET_POLL_MS
              ? `, waited ${quiet.waitedMs} ms for idle`
              : ""
            : `, NOT IDLE (${quiet.msPerS} ms CPU/s after ${quiet.waitedMs} ms)`) +
        (launched === null ? "" : `, launch ${ms(launched.totalTimeMs)}`) +
        (wakeups === null
          ? ""
          : `, JS ${wakeups.jsPerMinute ?? "?"} and process ${wakeups.processPerMinute} wake-ups/min`),
    );
    return true;
  };

  type Trace = { pid: string; remote: string };

  const startTrace = async (name: string): Promise<Trace | null> => {
    if (options.perfetto === null) return null;
    const remote = `/data/misc/perfetto-traces/${name}.pftrace`;
    const pid = (
      await shell(`perfetto --txt -c - -o ${remote} --background`, options.perfetto.config)
    ).trim();
    if (!/^\d+$/.test(pid)) throw new ScenarioError(`Perfetto didn't start: ${pid}`);
    return { pid, remote };
  };

  const stopTrace = async (trace: Trace | null, name: string): Promise<void> => {
    if (trace === null || options.perfetto === null) return;
    await shell(
      `kill -TERM ${trace.pid}; while kill -0 ${trace.pid} 2>/dev/null; do sleep 0.2; done`,
    );
    const local = `${options.perfetto.dir}/${name}.pftrace`;
    mkdirSync(options.perfetto.dir, { recursive: true });
    await device.pull(trace.remote, local);
    await shell(`rm -f ${trace.remote}`);
    write({ type: "trace", run, name, file: local });
    log(`  trace: ${local}`);
  };

  const runScenario = async (scenario: Scenario, variant: Variant): Promise<void> => {
    log(`${scenario.name} (${variant})`);
    // One label can sit in different places on different screens (Songs' Play, the transport's).
    targets.clear();
    const steps = scenario.steps(options.config);
    const launchesItself = steps[0]?.action.kind === "launch";
    const start = async (): Promise<void> => {
      if (launchesItself) return;
      await launch();
      await device.sleep(options.launchSettleMs);
      await ensureForeground();
      if (readOnly) await backToHome();
      const setup =
        typeof scenario.setup === "function" ? scenario.setup(options.config) : scenario.setup;
      if (options.playing === true && !(setup ?? []).some(playsMusic))
        for (const action of PLAY_SAVED_QUEUE) await unmeasured(action);
      for (const action of setup ?? []) await unmeasured(action);
    };
    const traceName = `${run}-${scenario.name}-${variant}`;
    let trace: Trace | null = null;
    try {
      if (scenario.needsImportLink === true && options.importLink === null)
        throw new ScenarioError(
          "The fixture has no importLink (scripts/perf/fixture.json or --import-link).",
        );
      if (scenario.needsArtist === true && options.config.artist === null)
        throw new ScenarioError(
          "The fixture has no artist (scripts/perf/fixture.json or --artist).",
        );
      if (scenario.needsPlaylist === true && !options.config.playlist?.trim())
        throw new ScenarioError(
          "The fixture has no playlist (scripts/perf/fixture.json or --playlist).",
        );
      if (scenario.needsSong === true && !options.config.song?.trim())
        throw new ScenarioError("The fixture has no song (scripts/perf/fixture.json or --song).");
      if (scenario.needsHomeCard === true && !options.config.homeCard?.trim())
        throw new ScenarioError(
          "The fixture has no Home card (scripts/perf/fixture.json or --home-card).",
        );
      if (scenario.needsLibraryRow === true && !options.config.libraryRow?.trim())
        throw new ScenarioError(
          "The fixture has no Library item (scripts/perf/fixture.json or --library-row).",
        );
      if (scenario.coldEachIteration !== true) await start();
      const iterations = options.iterations ?? scenario.iterations;
      const sampled = memorySampleIterations(scenario.memorySamples, iterations);
      const sampleMemory = async (iteration: number | null): Promise<void> => {
        await device.sleep(options.memoryIdleMs);
        write({
          type: "memory",
          run,
          scenario: scenario.name,
          variant,
          ...(iteration === null ? {} : { iteration }),
          ...parseMeminfo(await shell(`dumpsys meminfo ${pkg}`)),
        });
      };
      for (let i = 1; i <= scenario.warmup + iterations; i++) {
        const measured = i - scenario.warmup;
        // The first sample comes before the first measured iteration, after the warm-up.
        if (measured === 1 && sampled.has(0)) await sampleMemory(0);
        const recorded = i > scenario.warmup;
        if (scenario.coldEachIteration === true) await start();
        if (i === scenario.warmup + 1) trace = await startTrace(traceName);
        for (const [index, step] of steps.entries()) {
          const position = { iteration: i - scenario.warmup, index };
          let played = await measure(scenario, variant, step, position, recorded);
          // A step someone else's app got into is thrown away and played again (#1550).
          for (let again = 0; !played && again < STEP_ATTEMPTS - 1; again++)
            played = await measure(scenario, variant, step, position, recorded);
          if (!played)
            throw new ScenarioError(
              `Another app kept coming in front: ${step.measure} wasn't measured.`,
            );
        }
        for (const action of scenario.teardown ?? []) await unmeasured(action);
        if (scenario.coldEachIteration !== true) await ensureForeground();
        if (measured > 0 && measured < iterations && sampled.has(measured))
          await sampleMemory(measured);
      }
      await sampleMemory(scenario.memorySamples === undefined ? null : iterations);
    } catch (error) {
      if (!(error instanceof ScenarioError)) throw error;
      write({ type: "error", run, scenario: scenario.name, variant, message: error.message });
      log(`  skipped the rest of ${scenario.name}: ${error.message}`);
    } finally {
      await stopTrace(trace, traceName);
    }
  };

  // ---------------------------------------------------------------------------
  // The run

  await shell("input keyevent KEYCODE_WAKEUP");
  let artProfile: { install: string; classes: number; methods: number } | null = null;
  if (options.compile === "baseline") {
    const { install } = await compileWithBaseline(device, pkg);
    const { profile } = await readProfileState(device, pkg);
    artProfile = {
      install,
      classes: profile?.classes.size ?? 0,
      methods: profile?.methods.size ?? 0,
    };
    log(
      `profileinstaller: ${install}; ART's profile: ${artProfile.classes} classes, ${artProfile.methods} methods`,
    );
  } else if (options.compile !== null)
    await shell(`cmd package compile -m ${options.compile} -f ${pkg}`);
  const meta = await metadata();
  write({
    type: "run",
    schema: 1,
    run,
    label: options.label,
    startedAt: startedAt.toISOString(),
    dryRun: options.dryRun,
    runner: {
      commit: options.runnerCommit,
      node: process.version,
      scenarios: options.scenarios,
      variants: options.variants,
      iterations: options.iterations ?? null,
      settleMs: options.settleMs,
      windowMs: options.windowMs,
      launchSettleMs: options.launchSettleMs,
      compile: options.compile,
      glass: options.glass,
      perfetto: options.perfetto !== null,
      tabs: options.config.tabs,
      artist: options.config.artist,
      playlist: options.config.playlist,
      playing: options.playing === true,
    },
    ...meta,
    ...(options.compile === "baseline" ? { artProfile } : {}),
  });
  log(
    `${meta.device.model ?? "?"} (Android ${meta.device.android ?? "?"}), Wave ${
      meta.apk.versionName ?? "?"
    }, ${meta.display.refreshRateHz ?? "?"} Hz, ${meta.compilation?.status ?? "?"}, ` +
      (meta.perfBuild ? "perf build" : "no perf build: frames, startup and memory only"),
  );

  for (const variant of options.variants) {
    if (variant === "import") {
      const importing = findScenario("import");
      if (importing !== undefined) await runScenario(importing, variant);
    }
    for (const name of options.scenarios.filter((scenario) => scenario !== "import")) {
      const scenario = findScenario(name);
      if (scenario === undefined) throw new Error(`No scenario named ${name}.`);
      await runScenario(scenario, variant);
    }
  }
  write({
    type: "end",
    run,
    finishedAt: options.now().toISOString(),
    thermalStatus: parseThermalStatus(await shell("dumpsys thermalservice")),
  });
  return { run, out: options.out };
};
