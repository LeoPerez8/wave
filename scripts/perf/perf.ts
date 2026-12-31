// Wave's release performance runner (docs/performance/README.md).
//   node scripts/perf/perf.ts scenarios
//   node scripts/perf/perf.ts doctor [--serial <s>] [--dry-run]
//   node scripts/perf/perf.ts run [--scenario all|<a,b>] [--variant idle|import|idle,import]
//        [--label <l>] [--iterations <n>] [--commit <sha>] [--apk <file>] [--import-link <url>]
//        [--artist <name>] [--playlist <name>] [--album <name>] [--yt-artist <name>] [--compile <filter>] [--glass <probe>] [--perfetto] [--meta key=value]...
//        [--launch-settle <ms>] [--playing] [--out <file>] [--serial <s>] [--dry-run]
//        (--playing: each scenario starts by playing the saved queue, e.g. the seed's, #1559)
//        [--wait-idle] [--read-only] [--locale en|pt-BR] [--song <name>] [--home-card <label>] [--library-row <label>]
//        (--read-only: a phone with a real user's data, e.g. the weak reference phone; no install,
//        kill, log clear or compile, only scenarios that change nothing; docs/agents/weak-phone.md)
//        (--wait-idle: waits for an idle Wave before each touch, as `ab` does)
//        (--idle-below <ms>, also for `ab`: the CPU a second Wave counts as idle under, 150 by default;
//        raise it over a steady rate both builds share, which the numbers leave out anyway, #3318)
//        (--launch-settle: how long a launch settles before the steps, the fixture's launchSettleMs
//        by default; a longer one lets the launch's background work start, e.g. a --stale scan)
//        (--scenario glass runs the glass comparison's scenarios; --glass needs a perf build)
//   node scripts/perf/perf.ts ab --a <apk> --b <apk> --scenario <a,b> [--rounds <n>] [--iterations <n>]
//        [--a-label <l>] [--b-label <l>] [--compile <filter>] [--playing] [--busy-cores <n>]
//        [--keep-busy] [--during-work] [--data-a <tar> --data-b <tar>] [--out <dir>] [--serial <s>] [--dry-run]
//        (#2258: alternating A/B rounds on one emulator; per interaction the CPU work of the UI,
//        render and JS threads and the time to first content, with median, spread and a call)
//        (--data-a, --data-b: each build starts from its own copy of Wave's data, a tar on the
//        device of /data/data/<package> taken with that build settled on it, for builds whose
//        database schemas differ, #2691; without them both start from the data as the run finds it)
//        (--during-work: no wait for an idle Wave before a touch, so the taps land while background
//        work runs, e.g. a one-time re-read after an update, #2417; CPU then includes that work)
//   run, ab and emulator-check queue: one measurement at a time on the PC (measureQueue.ts);
//        the same command again waits for or shows the queued one's result, --again measures anew
//   node scripts/perf/perf.ts emulator-check [--noise-ms <ms>] [--iterations <n>] [--apk <file>]
//        [--artist <name>] [--playlist <name>] [--album <name>] [--yt-artist <name>] [--playing]
//        [--serial <s>] (reference-taps, then fails on a JS block over 50 ms or a tap kind's p90 past its budget)
//   node scripts/perf/perf.ts interaction-window <results.jsonl> <run> <scenario> <variant> <measure> <kind>
//   node scripts/perf/perf.ts interactions <plan.json> <baseline.json> <candidate.json>
//   node scripts/perf/perf.ts arms <manifest.json> [--out <report.json>]
//        (paired runs pooled per arm against the #2209 contract, #2246: armReport.ts)
//   node scripts/perf/perf.ts attribute <results.jsonl> <app log> [--out <attribution.json>]
//        (each traced attempt's window split by thread and work from its Perfetto trace, #2246)
//   node scripts/perf/perf.ts summary <results.jsonl>
//   node scripts/perf/perf.ts compare <before.jsonl> <after.jsonl>
//   node scripts/perf/perf.ts profile generate --apk <unminified release APK> [--commit <sha>]
//        [--iterations <n>] [--launch-settle <ms>] [--serial <s>] [--dry-run]
//   node scripts/perf/perf.ts profile check-apk <apk> [--mapping <mapping.txt>] [--min-coverage <0-1>]
//   node scripts/perf/perf.ts profile device [--install] [--serial <s>] [--dry-run]
//   node scripts/perf/perf.ts profile status
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  GLASS_PROBES,
  GLASS_PROBE_SUMMARY,
  readGlassProbe,
} from "../../packages/core/src/index.ts";
import { compareRuns, windowFromSteps } from "./interactionRuns.ts";
import {
  armRows,
  formatArmRows,
  formatArmPhases,
  armScans,
  formatArmScans,
  menuLines,
  nearestRank,
  type LoadedRun,
  type Manifest,
} from "./armReport.ts";
import {
  attribute,
  CATEGORIES,
  CATEGORY_LABELS,
  phaseWindows,
  stepWindows,
  withTraceDisplays,
} from "./traceAttribution.ts";
import { compareArms, formatComparisonTable, idleLine, notIdleSteps, type ArmStep } from "./ab.ts";
import { restoreData, runRounds, snapshotData, type Arm } from "./abRun.ts";
import { emulatorPid, hostLoad, readProcessTimes } from "./hostLoad.ts";
import { measurementKey, queued } from "./measureQueue.ts";
import { adbDevice, installApk, listDevices } from "./adb.ts";
import {
  checkApkProfile,
  formatProfile,
  looksMinified,
  parseProfileText,
  readApkProfile,
  type ProfileRules,
} from "./artProfile.ts";
import { parsePackage, parseRefreshRate, parseThermalStatus } from "./device.ts";
import { FakeDevice } from "./fakeDevice.ts";
import {
  compareSummaries,
  formatComparison,
  formatFrameParts,
  formatPhases,
  formatSummary,
  formatWakeups,
  summarize,
} from "./metrics.ts";
import { compareMemory, formatGrowth, formatMemoryComparison, memoryGrowth } from "./memory.ts";
import { compileWithBaseline, generateProfiles, readProfileState } from "./profileDevice.ts";
import { DEFAULT_NOISE_MS, formatVerdict, runEmulatorCheck } from "./emulatorCheck.ts";
import { comparability, reactCompilerOf, readResults, type Results } from "./results.ts";
import { runPerf, type Device, type RunOptions } from "./runner.ts";
import {
  ALL_SCENARIOS,
  GLASS_SCENARIOS,
  SCENARIOS,
  VARIANTS,
  type Locale,
  type Variant,
} from "./scenarios.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = join(here, "..", "..");

interface Fixture {
  readonly package: string;
  readonly tabs: readonly string[];
  readonly importLink: string | null;
  /** The artist push-artist opens (`ScenarioConfig.artist`). */
  readonly artist: string | null;
  /** The playlist push-playlist opens (`ScenarioConfig.playlist`). */
  readonly playlist: string | null;
  /** The album reference-taps opens (`ScenarioConfig.album`). */
  readonly album?: string | null;
  /** The YT Music artist reference-taps opens (`ScenarioConfig.ytArtist`). */
  readonly ytArtist?: string | null;
  /** The song hold-song holds on Library › Songs (`ScenarioConfig.song`). */
  readonly song?: string | null;
  /** The Home card hold-home-card holds (`ScenarioConfig.homeCard`). */
  readonly homeCard?: string | null;
  /** The Library tab item hold-library-row holds (`ScenarioConfig.libraryRow`). */
  readonly libraryRow?: string | null;
  readonly settleMs: number;
  readonly windowMs: number;
  readonly launchSettleMs: number;
  readonly memoryIdleMs: number;
  readonly flushTimeoutMs: number;
}

const fixture = JSON.parse(readFileSync(join(here, "fixture.json"), "utf8")) as Fixture;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    serial: { type: "string" },
    scenario: { type: "string", default: "all" },
    variant: { type: "string", default: "idle" },
    label: { type: "string", default: "run" },
    iterations: { type: "string" },
    commit: { type: "string" },
    apk: { type: "string" },
    "import-link": { type: "string" },
    artist: { type: "string" },
    playlist: { type: "string" },
    album: { type: "string" },
    "yt-artist": { type: "string" },
    compile: { type: "string" },
    glass: { type: "string" },
    perfetto: { type: "boolean", default: false },
    meta: { type: "string", multiple: true, default: [] },
    out: { type: "string" },
    mapping: { type: "string" },
    "min-coverage": { type: "string", default: "0.9" },
    install: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
    "noise-ms": { type: "string" },
    "launch-settle": { type: "string" },
    "read-only": { type: "boolean", default: false },
    locale: { type: "string", default: "en" },
    song: { type: "string" },
    "home-card": { type: "string" },
    "library-row": { type: "string" },
    playing: { type: "boolean", default: false },
    a: { type: "string" },
    b: { type: "string" },
    "a-label": { type: "string" },
    "b-label": { type: "string" },
    rounds: { type: "string", default: "6" },
    "busy-cores": { type: "string" },
    "keep-busy": { type: "boolean", default: false },
    "data-a": { type: "string" },
    "data-b": { type: "string" },
    "during-work": { type: "boolean", default: false },
    "wait-idle": { type: "boolean", default: false },
    "idle-below": { type: "string" },
    again: { type: "boolean", default: false },
  },
});

/** The artist push-artist opens: --artist, the fixture's, or on the simulated phone its own. */
const artist = (): string | null =>
  values.artist ?? fixture.artist ?? (values["dry-run"] ? "Radiohead" : null);

/** The playlist to open; dry runs use the simulated phone's named playlist. */
const playlist = (): string | null =>
  values.playlist ?? fixture.playlist ?? (values["dry-run"] ? "Favorites" : null);

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

const gitCommit = (): string | null => {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    }).trim();
  } catch {
    return null;
  }
};

/** The phone to use: --serial, or the only one attached. */
const pickDevice = async (): Promise<Device> => {
  if (values["dry-run"])
    return new FakeDevice({
      tabs: [...fixture.tabs, "Search"],
      artist: artist() ?? "Radiohead",
      playlist: playlist() ?? "Favorites",
    });
  const devices = await listDevices();
  const ready = devices.filter((device) => device.state === "device");
  const serial = values.serial ?? (ready.length === 1 ? ready[0]?.serial : undefined);
  if (serial === undefined)
    return fail(
      ready.length === 0
        ? `No phone attached (adb devices: ${devices.map((d) => `${d.serial} ${d.state}`).join(", ") || "none"}).` +
            " Use --dry-run to check the runner without one."
        : `Several phones attached (${ready.map((d) => d.serial).join(", ")}): pick one with --serial.`,
    );
  if (!ready.some((device) => device.serial === serial))
    return fail(
      `${serial} isn't ready (adb devices says: ${devices.find((d) => d.serial === serial)?.state ?? "absent"}).`,
    );
  return adbDevice(serial);
};

const read = (file: string | undefined): Results => {
  if (file === undefined) return fail("Give a results file.");
  return readResults(readFileSync(file, "utf8"));
};

const describeRun = (results: Results): string => {
  const run = results.run;
  if (run === null) return "(no run record)";
  const library = run.library;
  return [
    `${run.label}${run.dryRun ? " (DRY RUN: simulated numbers)" : ""}, ${run.startedAt}`,
    `Wave ${run.apk.versionName ?? "?"} (${run.apk.versionCode ?? "?"}), commit ${run.apk.commit ?? "unknown"}` +
      `, ${run.perfBuild ? `perf build (React Compiler ${reactCompilerOf(run)})` : "not a perf build"}, ${run.compilation?.status ?? "?"} (${run.compilation?.reason ?? "?"})`,
    `${run.device.manufacturer ?? ""} ${run.device.model ?? "?"}, Android ${run.device.android ?? "?"} (SDK ${run.device.sdk ?? "?"})` +
      `, ${run.display.refreshRateHz ?? "?"} Hz (motion smoothness ${run.display.refreshRateMode ?? "?"}), thermal ${run.thermalStatus ?? "?"}`,
    `Library: ${library.tracks ?? "?"} songs, ${library.playlists ?? "?"} playlists (${library.playlistItems ?? "?"} entries, largest ${
      library.largestPlaylist ?? "?"
    }), ${library.playEvents ?? "?"} plays`,
    ...(typeof run.app?.["glass.probe"] === "string"
      ? [
          `Glass: probe ${run.app["glass.probe"]}, blur ${String(run.app["glass.blur"])}, refraction ${String(
            run.app["glass.refraction"],
          )}, tint ${String(run.app["glass.tint"])}, rim ${String(run.app["glass.rim"])}`,
        ]
      : []),
  ].join("\n");
};

const check = (ok: boolean, line: string): void => console.log(`${ok ? "ok  " : "WARN"} ${line}`);

const mb = (kb: number | undefined): string => (kb === undefined ? "-" : (kb / 1024).toFixed(1));

const median = (numbers: readonly number[]): number | null => {
  const sorted = numbers.toSorted((a, b) => a - b);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

// ---------------------------------------------------------------------------
// ART profiles (#317, docs/performance/317-android-profiles.md)

/** Where Wave's profiles are checked in; withArtProfiles copies them in at prebuild. */
const PROFILES = join(root, "apps", "mobile", "profiles");
const PROFILES_META = "profiles.json";

/** What a change since the profiles were generated can make them miss: native code. */
const NATIVE_PATHS = [
  "apps/mobile/modules/",
  "apps/mobile/plugins/",
  "apps/mobile/app.config.ts",
  "apps/mobile/package.json",
  "pnpm-lock.yaml",
];

const ruleCount = (rules: ProfileRules) => ({
  classes: rules.classes.size,
  methods: rules.methods.size,
});

const readChecked = (name: string): ProfileRules | undefined => {
  const file = join(PROFILES, name);
  return existsSync(file) ? parseProfileText(readFileSync(file, "utf8")).rules : undefined;
};

const profileCommands: Record<string, () => Promise<void>> = {
  generate: async () => {
    if (values.apk === undefined && !values["dry-run"])
      fail("Give the unminified release APK to profile: --apk <file> (see the #317 doc).");
    if (values.apk !== undefined) {
      const apk = readApkProfile(readFileSync(values.apk));
      if (looksMinified(apk))
        fail(
          `${values.apk} was minified by R8: its class names won't match the next build's. ` +
            "Build it with -Pandroid.enableMinifyInReleaseBuilds=false.",
        );
    }
    const device = await pickDevice();
    if (values.apk !== undefined && !values["dry-run"]) await installApk(device.serial, values.apk);
    const iterations = values.iterations === undefined ? 3 : Number(values.iterations);
    const generated = await generateProfiles(device, {
      package: fixture.package,
      tabs: fixture.tabs,
      launchSettleMs:
        values["launch-settle"] === undefined
          ? fixture.launchSettleMs
          : Number(values["launch-settle"]),
      settleMs: fixture.settleMs,
      startupLaunches: 3,
      journeyIterations: iterations,
      log: (line) => console.log(line),
    });
    const installed = parsePackage(await device.shell(`dumpsys package ${fixture.package}`));
    // A dry run's profile is made up: it never goes into the app.
    const dir = values["dry-run"] ? join(root, "perf-results", "profiles-dry-run") : PROFILES;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "baseline-prof.txt"), formatProfile(generated.baseline));
    writeFileSync(join(dir, "startup-prof.txt"), formatProfile(generated.startup));
    const meta = {
      generatedAt: new Date().toISOString(),
      dryRun: values["dry-run"],
      commit: values.commit ?? gitCommit(),
      apk: {
        file: values.apk ?? null,
        sha256:
          values.apk === undefined
            ? null
            : createHash("sha256").update(readFileSync(values.apk)).digest("hex"),
        versionName: installed?.versionName ?? null,
        versionCode: installed?.versionCode ?? null,
      },
      device: generated.device,
      startupLaunches: 3,
      journeyIterations: iterations,
      missed: generated.missed,
      rules: { baseline: ruleCount(generated.baseline), startup: ruleCount(generated.startup) },
    };
    writeFileSync(join(dir, PROFILES_META), `${JSON.stringify(meta, null, 2)}\n`);
    console.log(
      `\nWrote ${dir}: baseline ${meta.rules.baseline.classes} classes, ${meta.rules.baseline.methods} methods; ` +
        `startup ${meta.rules.startup.classes} classes, ${meta.rules.startup.methods} methods.`,
    );
    if (generated.missed.length > 0)
      console.log(`WARN the journey missed ${generated.missed.length} target(s): see above.`);
  },

  "check-apk": async () => {
    const file = positionals[2];
    if (file === undefined) return fail("Give the APK: profile check-apk <apk>.");
    const baseline = readChecked("baseline-prof.txt");
    const startup = readChecked("startup-prof.txt");
    const report = checkApkProfile(readApkProfile(readFileSync(file)), {
      ...(values.mapping === undefined ? {} : { mapping: readFileSync(values.mapping, "utf8") }),
      ...(baseline === undefined ? {} : { baseline }),
      ...(startup === undefined ? {} : { startup }),
    });
    const problems: string[] = [];
    check(report.packaged, "assets/dexopt/baseline.prof is in the APK");
    if (!report.packaged) problems.push("no baseline.prof");
    check(report.metadata, "assets/dexopt/baseline.profm (needed on Android 12+) is in the APK");
    if (!report.metadata) problems.push("no baseline.profm");
    console.log(
      `     ${report.classes} classes, ${report.methods.total} methods (${report.methods.hot} hot, ` +
        `${report.methods.startup} startup, ${report.methods.postStartup} post-startup)`,
    );
    console.log(
      `     classes by origin: ${Object.entries(report.classesByGroup)
        .toSorted(([, a], [, b]) => b - a)
        .map(([group, count]) => `${group} ${count}`)
        .join(", ")}`,
    );
    if (report.baseline === null)
      console.log("     no profile checked in under apps/mobile/profiles/");
    else {
      const share =
        report.baseline.expected === 0 ? 1 : report.baseline.shipped / report.baseline.expected;
      const enough = share >= Number(values["min-coverage"]);
      check(
        enough,
        `${report.baseline.shipped} of the ${report.baseline.expected} classes Wave's baseline names (and R8 kept) are in the APK's profile` +
          (values.mapping === undefined ? " (no --mapping: classes R8 renamed go unchecked)" : ""),
      );
      if (!enough) {
        problems.push(`baseline coverage ${(share * 100).toFixed(1)}%`);
        for (const type of report.baseline.missing.slice(0, 10))
          console.log(`       missing ${type}`);
      }
    }
    if (report.startup !== null)
      console.log(
        `     ${report.startup.inPrimaryDex} of the ${report.startup.expected} startup classes are in classes.dex`,
      );
    if (problems.length > 0)
      fail(`\nThe APK's profile isn't what Wave ships: ${problems.join(", ")}.`);
  },

  device: async () => {
    const device = await pickDevice();
    const pkg = fixture.package;
    if (values.install) {
      const { install } = await compileWithBaseline(device, pkg);
      console.log(`profileinstaller: ${install}; compiled speed-profile`);
    }
    const { compilation, profile } = await readProfileState(device, pkg);
    console.log(
      `compiler filter: ${compilation?.status ?? "?"} (reason ${compilation?.reason ?? "?"})`,
    );
    console.log(
      profile === null
        ? "ART holds no profile for Wave"
        : `ART's profile for Wave: ${profile.classes.size} classes, ${profile.methods.size} methods`,
    );
  },

  status: async () => {
    const file = join(PROFILES, PROFILES_META);
    if (!existsSync(file)) {
      console.log(
        "No profile generated yet (apps/mobile/profiles/). See docs/performance/317-android-profiles.md.",
      );
      return;
    }
    const meta = JSON.parse(readFileSync(file, "utf8")) as {
      generatedAt: string;
      commit: string | null;
      rules: Record<string, { classes: number; methods: number }>;
    };
    console.log(`Generated ${meta.generatedAt} from ${meta.commit ?? "an unknown commit"}.`);
    if (meta.commit === null) return;
    const since = execFileSync(
      "git",
      ["log", "--oneline", `${meta.commit}..HEAD`, "--", ...NATIVE_PATHS],
      { cwd: root, encoding: "utf8", windowsHide: true },
    ).trim();
    if (since === "") console.log("No native change since: the profiles are current.");
    else
      console.log(
        `Native changes since then (regenerate the profiles, see the #317 doc):\n${since}`,
      );
  },
};

const interactionFile = (i: number) => {
  const path = positionals[i];
  if (!path) throw new Error("interactions requires plan, baseline and candidate JSON files");
  return JSON.parse(readFileSync(path, "utf8"));
};

const sha256 = (file: string): string =>
  createHash("sha256").update(readFileSync(file)).digest("hex");

/** The runner's options from the command line, with [over] on top. */
const perfOptions = (
  over: Pick<RunOptions, "label" | "scenarios" | "out" | "apkFile"> & Partial<RunOptions>,
): RunOptions => {
  const idleBelow = values["idle-below"] === undefined ? undefined : Number(values["idle-below"]);
  if (idleBelow !== undefined && !(idleBelow > 0))
    fail(`--idle-below takes ms of CPU a second, not ${values["idle-below"]}`);
  const manual: Record<string, string> = {};
  for (const pair of values.meta) {
    const at = pair.indexOf("=");
    if (at < 1) fail(`--meta takes key=value, not ${pair}`);
    manual[pair.slice(0, at)] = pair.slice(at + 1);
  }
  return {
    package: fixture.package,
    variants: ["idle"],
    ...(values.iterations === undefined ? {} : { iterations: Number(values.iterations) }),
    config: {
      tabs: fixture.tabs,
      artist: artist(),
      playlist: playlist(),
      album: values.album ?? fixture.album ?? null,
      ytArtist: values["yt-artist"] ?? fixture.ytArtist ?? null,
      song: values.song ?? (values["dry-run"] ? "Airbag" : (fixture.song ?? null)),
      homeCard: values["home-card"] ?? fixture.homeCard ?? null,
      libraryRow: values["library-row"] ?? fixture.libraryRow ?? null,
    },
    importLink: values["import-link"] ?? fixture.importLink,
    settleMs: fixture.settleMs,
    windowMs: fixture.windowMs,
    launchSettleMs:
      values["launch-settle"] === undefined
        ? fixture.launchSettleMs
        : Number(values["launch-settle"]),
    memoryIdleMs: fixture.memoryIdleMs,
    flushTimeoutMs: fixture.flushTimeoutMs,
    ...(idleBelow === undefined ? {} : { quietMsPerS: idleBelow }),
    playing: values.playing,
    commit: values.commit ?? null,
    runnerCommit: gitCommit(),
    manual,
    compile: values.compile ?? null,
    glass: null,
    perfetto: null,
    dryRun: values["dry-run"],
    log: (line) => console.log(line),
    now: () => new Date(),
    ...over,
  };
};

// Offline and off the charger for an A/B's run. The emulator always reports a charger, so a job
// that waits for one (Normalize Volume's Library measurement decodes every song, about a core)
// ran through every arm, started over by each restore, and Wave never went idle.
const ISOLATE = "svc wifi disable; svc data disable; dumpsys battery unplug";
const RECONNECT = "svc wifi enable; svc data enable; dumpsys battery reset";

/** Each step of the arms' results files, with whether its arm ran on a busy PC. */
const armSteps = (runs: readonly { arm: Arm; out: string; busy: boolean }[], arm: Arm): ArmStep[] =>
  runs
    .filter((run) => run.arm === arm && existsSync(run.out))
    .flatMap((run) => read(run.out).steps.map((step) => ({ step, busy: run.busy })));

const commands: Record<string, () => Promise<{ out: string; report: string } | void>> = {
  scenarios: async () => {
    for (const scenario of SCENARIOS)
      console.log(`${scenario.name.padEnd(18)} ${scenario.iterations}x  ${scenario.summary}`);
    console.log(
      `\nall = ${ALL_SCENARIOS.join(", ")}\nglass = ${GLASS_SCENARIOS.join(", ")}\nby name only: ${SCENARIOS.filter(
        (scenario) => scenario.byName === true,
      )
        .map((scenario) => scenario.name)
        .join(", ")}\nvariants: ${VARIANTS.join(", ")} (import runs "import" first)`,
    );
    console.log("\nglass probes (--glass, perf builds only):");
    for (const probe of GLASS_PROBES)
      console.log(`  ${probe.padEnd(10)} ${GLASS_PROBE_SUMMARY[probe]}`);
  },

  doctor: async () => {
    const device = await pickDevice();
    const pkg = fixture.package;
    const apk = parsePackage(await device.shell(`dumpsys package ${pkg}`));
    check(
      apk !== null,
      apk === null
        ? `${pkg} isn't installed`
        : `Wave ${apk.versionName} (${apk.versionCode}) installed`,
    );
    const rate = parseRefreshRate(await device.shell("dumpsys display"));
    check(
      rate !== null && rate >= 119,
      `display at ${rate ?? "?"} Hz (set Motion smoothness to Adaptive or High, screen on)`,
    );
    for (const key of [
      "window_animation_scale",
      "transition_animation_scale",
      "animator_duration_scale",
    ]) {
      const scale = (await device.shell(`settings get global ${key}`)).trim();
      check(scale === "1.0" || scale === "1" || scale === "null", `${key} = ${scale}`);
    }
    const stayOn = (await device.shell("settings get global stay_on_while_plugged_in")).trim();
    check(
      stayOn !== "0",
      `stay awake while plugged in = ${stayOn} (adb shell svc power stayon usb)`,
    );
    const thermal = parseThermalStatus(await device.shell("dumpsys thermalservice"));
    check(thermal === null || thermal === 0, `thermal status ${thermal ?? "?"}`);
    const top = await device.shell(
      "dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity'",
    );
    check(true, `in front now: ${top.trim().split("\n")[0] ?? "?"}`);
    check(
      fixture.importLink !== null,
      `fixture importLink ${fixture.importLink ?? "not set (the import variant can't run)"}`,
    );
    check(
      fixture.artist !== null,
      `fixture artist ${fixture.artist ?? "not set (push-artist can't run)"}`,
    );
    check(
      playlist() !== null,
      `fixture playlist ${playlist() ?? "not set (push-playlist can't run; use --playlist)"}`,
    );
    console.log(
      "\nWhether the APK is a perf build shows in the run's first line (it waits for the app's first flush).",
    );
  },

  run: async () => {
    const scenarios =
      // `all` and `glass` name their groups and mix with single scenarios: `glass,tab-switch`.
      values.scenario
        .split(",")
        .flatMap((name) =>
          name === "all" ? ALL_SCENARIOS : name === "glass" ? GLASS_SCENARIOS : [name],
        );
    const glass = values.glass === undefined ? null : readGlassProbe(values.glass);
    if (values.glass !== undefined && glass === null)
      fail(`No glass probe named ${values.glass}. Probes: ${GLASS_PROBES.join(", ")}.`);
    for (const name of scenarios)
      if (!SCENARIOS.some((scenario) => scenario.name === name))
        fail(`No scenario named ${name}. See: perf.ts scenarios`);
    const variants = values.variant.split(",") as Variant[];
    for (const variant of variants)
      if (!VARIANTS.includes(variant)) fail(`No variant named ${variant}.`);
    const readOnly = values["read-only"];
    if (readOnly && values.apk !== undefined)
      fail(
        "--read-only installs nothing: drop --apk (a debug build replacing a release one deletes Wave's data).",
      );
    if (values.locale !== "en" && values.locale !== "pt-BR")
      fail(`--locale takes en or pt-BR, not ${values.locale}`);
    const locale: Locale = values.locale === "pt-BR" ? "pt-BR" : "en";
    const device = await pickDevice();
    let apkFile: { path: string; sha256: string } | null = null;
    if (values.apk !== undefined) {
      apkFile = {
        path: values.apk,
        sha256: createHash("sha256").update(readFileSync(values.apk)).digest("hex"),
      };
      if (!values["dry-run"]) await installApk(device.serial, values.apk);
    }
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const out =
      values.out ??
      join(
        root,
        "perf-results",
        `${values.label}-${stamp}${values["dry-run"] ? "-dry-run" : ""}.jsonl`,
      );
    const result = await runPerf(
      device,
      perfOptions({
        label: values.label,
        scenarios,
        variants,
        apkFile,
        glass,
        perfetto: values.perfetto
          ? {
              dir: join(root, "perf-results", "traces"),
              config: readFileSync(join(here, "perfetto.pbtx"), "utf8"),
            }
          : null,
        readOnly,
        locale,
        out,
        // As `ab` does before each touch, for a single build's own breakdown.
        quietBeforeTouch: values["wait-idle"],
      }),
    );
    console.log(`\nResults: ${result.out}\n`);
    printSummary(read(result.out));
    return { out: result.out, report: "" };
  },

  ab: async () => {
    const [a, b] = [values.a, values.b];
    if (a === undefined || b === undefined) return fail("Give both builds: --a <apk> --b <apk>.");
    const scenarios = values.scenario.split(",");
    if (values.scenario === "all") fail("Name the interactions' scenarios: --scenario <a,b>.");
    for (const name of scenarios)
      if (!SCENARIOS.some((scenario) => scenario.name === name))
        fail(`No scenario named ${name}. See: perf.ts scenarios`);
    const rounds = Number(values.rounds);
    if (!Number.isInteger(rounds) || rounds < 1)
      fail(`--rounds takes a count, not ${values.rounds}`);
    const busyCores = values["busy-cores"] === undefined ? undefined : Number(values["busy-cores"]);
    const labels = {
      a: values["a-label"] ?? a.replace(/^.*[\\/]/, ""),
      b: values["b-label"] ?? b.replace(/^.*[\\/]/, ""),
    };
    const data = { A: values["data-a"], B: values["data-b"] };
    if ((data.A === undefined) !== (data.B === undefined))
      fail("Give both builds' data or neither: --data-a <tar> --data-b <tar>.");
    const dry = values["dry-run"];
    const device = await pickDevice();
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const dir = values.out ?? join(root, "perf-results", `ab-${stamp}${dry ? "-dry-run" : ""}`);
    mkdirSync(dir, { recursive: true });
    const apks = { A: { path: a, sha256: sha256(a) }, B: { path: b, sha256: sha256(b) } };
    const port = /^emulator-(\d+)$/.exec(device.serial)?.[1];
    const qemu = port === undefined ? null : emulatorPid(Number(port));
    if (!dry) {
      if (port === undefined)
        fail(`${device.serial} isn't an emulator: ab puts Wave's data back as root.`);
      if (data.A === undefined) await snapshotData(device, fixture.package);
      // Offline for the run: a network lookup (release dates, sync) lands in one arm and not the
      // other, and its work counts as the tap's.
      await device.shell(ISOLATE);
    }
    console.log(
      `A/B on ${device.serial}: A ${labels.a}, B ${labels.b}; ${rounds} rounds of ${scenarios.join(", ")}`,
    );
    let runs: Awaited<ReturnType<typeof runRounds>>;
    try {
      runs = await runRounds(rounds, {
        install: async (arm) => {
          if (!dry) await installApk(device.serial, apks[arm].path, { downgrade: true });
        },
        restore: async (arm) => {
          if (!dry) await restoreData(device, fixture.package, data[arm]);
        },
        measure: async (arm, round, out) => {
          await runPerf(
            device,
            perfOptions({
              label: `${arm}-r${round}`,
              scenarios,
              apkFile: apks[arm],
              out,
              // --during-work measures the taps over the background work an idle wait would skip.
              quietBeforeTouch: !values["during-work"],
              // What a phone runs: the APK compiled with the profile it ships.
              compile: values.compile ?? (dry ? null : "baseline"),
            }),
          );
        },
        watchLoad: () => {
          const before = readProcessTimes();
          const started = Date.now();
          return () =>
            before.size === 0
              ? null
              : hostLoad(before, readProcessTimes(), (Date.now() - started) / 1000, [
                  ...(qemu === null ? [] : [qemu]),
                  process.pid,
                ]);
        },
        outFor: (arm, round) => join(dir, `${arm}-r${round}.jsonl`),
        log: (line) => console.log(line),
        ...(busyCores === undefined ? {} : { busyCores }),
      });
    } finally {
      // A failure here (the device gone) must not hide the error that ended the run.
      if (!dry)
        await device
          .shell(RECONNECT)
          .catch((error: unknown) =>
            console.error(
              `Couldn't put ${device.serial}'s network and charger back: ${String(error)}`,
            ),
          );
    }
    const steps = { A: armSteps(runs, "A"), B: armSteps(runs, "B") };
    const rows = compareArms(steps.A, steps.B, values["keep-busy"]);
    const busy = runs.filter((run) => run.busy);
    const report = [
      `A/B on ${device.serial}${dry ? " (DRY RUN: simulated numbers)" : ""}: ${rounds} rounds, alternating`,
      `A: ${labels.a} (sha256 ${apks.A.sha256.slice(0, 12)})`,
      `B: ${labels.b} (sha256 ${apks.B.sha256.slice(0, 12)})`,
      busy.length === 0
        ? "PC load: no arm ran beside other work."
        : `PC load: ${busy.length} of ${runs.length} arms ran beside other work and are ${
            values["keep-busy"] ? "kept (--keep-busy)" : "left out"
          }: ${busy.map((run) => `${run.arm}-r${run.round}`).join(", ")}.`,
      values["during-work"]
        ? "Idle: not waited for (--during-work): taps land while background work runs, and CPU includes it."
        : idleLine(notIdleSteps(steps.A), notIdleSteps(steps.B)),
      "",
      "Work is CPU time from the tap to the end of the step's window; cells are median (middle half, samples).",
      "",
      rows.every((row) => row.metrics.every((m) => m.a === null && m.b === null))
        ? "No step was left to compare: every arm ran on a busy PC, Wave never went idle, or nothing was measured. Free the PC (or --keep-busy), let Wave idle and run again with --again."
        : formatComparisonTable(rows, labels),
    ].join("\n");
    writeFileSync(join(dir, "report.md"), `${report}\n`);
    writeFileSync(join(dir, "rounds.json"), `${JSON.stringify(runs, null, 2)}\n`);
    console.log(`\n${report}\n\nResults: ${dir}`);
    return { out: dir, report };
  },

  "emulator-check": async () => {
    if (values["dry-run"])
      fail("The emulator check reads the app log on a real device: it has no dry run.");
    const noiseMs =
      values["noise-ms"] === undefined ? DEFAULT_NOISE_MS : Number(values["noise-ms"]);
    if (!Number.isFinite(noiseMs) || noiseMs < 0)
      fail(`--noise-ms takes milliseconds, not ${values["noise-ms"]}`);
    if (artist() === null || playlist() === null)
      fail(
        "reference-taps needs --artist and --playlist (on Artists' and Playlists' first screens).",
      );
    const device = await pickDevice();
    if (values.apk !== undefined) await installApk(device.serial, values.apk);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const out = values.out ?? join(root, "perf-results", `emulator-check-${stamp}.jsonl`);
    const result = await runEmulatorCheck(device, {
      package: fixture.package,
      noiseMs,
      runScenario: async () => {
        await runPerf(
          device,
          perfOptions({
            label: values.label === "run" ? "emulator-check" : values.label,
            scenarios: ["reference-taps"],
            importLink: null,
            apkFile: null,
            out,
            dryRun: false,
          }),
        );
      },
    });
    const results = read(out);
    console.log(`
Results: ${out}
${describeRun(results)}`);
    console.log(
      `${result.avd === null ? "Not an emulator" : `Emulator ${result.avd}`}; app log judged from ${result.since}
`,
    );
    for (const error of results.errors)
      console.log(`Not measured: ${error.scenario} (${error.variant}): ${error.message}`);
    const verdict = formatVerdict(result.verdict, noiseMs);
    console.log(verdict);
    if (!result.verdict.ok) process.exitCode = 1;
    return { out, report: verdict };
  },

  "interaction-window": async () => {
    const [, file, round, scenario, variant, measure, kind] = positionals;
    const results = withTraceDisplays(read(file));
    if (!round || !scenario || !variant || !measure || !kind)
      throw new Error("Expected file, round, scenario, variant, measure and action kind");
    if (!results.run?.perfBuild || results.run.dryRun || !results.end || results.errors.length)
      throw new Error("Need a complete real perf run with no skipped scenarios");
    const steps = results.steps.filter(
      (s) => s.scenario === scenario && s.variant === variant && s.measure === measure,
    );
    if (!steps.length) throw new Error("No matching attempts");
    console.log(JSON.stringify(windowFromSteps(round, kind, steps)));
  },
  interactions: async () => {
    const report = compareRuns(interactionFile(1), interactionFile(2), interactionFile(3));
    console.log(JSON.stringify(report, null, 2));
    if (!report.pass) process.exitCode = 1;
  },
  arms: async () => {
    const file = positionals[1];
    if (!file) throw new Error("Usage: perf.ts arms <manifest.json> [--out <report.json>]");
    const manifest = JSON.parse(readFileSync(file, "utf8")) as Manifest;
    const at = (path: string): string => resolve(dirname(file), path);
    const runs: LoadedRun[] = manifest.runs.map((run) => ({
      ...run,
      data: withTraceDisplays(readResults(readFileSync(at(run.results), "utf8"))),
      logText: run.log === undefined ? "" : readFileSync(at(run.log), "utf8"),
    }));
    const hz =
      runs.find((run) => run.data.run?.display.refreshRateHz)?.data.run?.display.refreshRateHz ??
      manifest.hz;
    if (!hz) throw new Error("No run recorded the display's refresh rate: give the manifest's hz");
    const rows = armRows(manifest, runs);
    console.log(`${manifest.device}, ${hz} Hz\n`);
    console.log(formatArmRows(rows, hz));
    console.log("Where the time went (p50 / p90 ms; frame parts: each attempt's slowest frame):\n");
    console.log(formatArmPhases(rows));
    const scans = armScans(manifest, runs);
    if (scans.length > 0)
      console.log(`\nScans (the app log's "Scan done" lines):\n\n${formatArmScans(scans)}`);
    if (values.out) writeFileSync(values.out, JSON.stringify({ hz, rows, scans }, null, 2) + "\n");
  },
  attribute: async () => {
    const [, file, logFile] = positionals;
    if (!file || !logFile)
      throw new Error("Usage: perf.ts attribute <results.jsonl> <app log> [--out <file>]");
    const data = read(file);
    if (data.traces.length > 1)
      throw new Error("Attribute one scenario and variant per trace file");
    const results = withTraceDisplays(data);
    const trace = results.traces[0]?.file;
    if (trace === undefined) throw new Error(`${file} took no trace (run --perfetto)`);
    const since = results.run?.startedAt ?? "";
    const steps = results.steps.map((step) => ({ ...step, touchAt: step.touchAt ?? null }));
    const phases = phaseWindows(steps);
    const windows = stepWindows(
      steps,
      menuLines(readFileSync(logFile, "utf8"), since),
      results.steps.some((step) => step.scenario.startsWith("hold-")) ? 1 : 0,
      typeof results.run?.runner.windowMs === "number" ? results.run.runner.windowMs : undefined,
    );
    if (windows.length === 0 && phases.length === 0)
      throw new Error(`No matched attempt windows in ${file} and ${logFile}`);
    const all = attribute(trace, fixture.package, [...windows, ...phases]);
    const byWindow = new Map(windows.map(({ id }) => [id, all.get(id)!]));
    const byPhase = Object.fromEntries(phases.map(({ id }) => [id, all.get(id)!]));
    const lines = [`${windows.length} attempts traced in ${trace}`, ""];
    lines.push("| Where the time went | p50 ms | range ms |", "| --- | --: | --: |");
    lines.push(
      `| Window (attempt latency) | ${nearestRank(
        windows.map((w) => w.endMs - w.startMs),
        windows.length,
        50,
      )?.toFixed(
        0,
      )} | ${Math.min(...windows.map((w) => w.endMs - w.startMs)).toFixed(0)}–${Math.max(
        ...windows.map((w) => w.endMs - w.startMs),
      ).toFixed(0)} |`,
    );
    for (const category of CATEGORIES) {
      const ms = [...byWindow.values()].map((row) => row[category]);
      lines.push(
        `| ${CATEGORY_LABELS[category]} | ${nearestRank(ms, ms.length, 50)?.toFixed(0)} | ${Math.min(
          ...ms,
        ).toFixed(0)}–${Math.max(...ms).toFixed(0)} |`,
      );
    }
    console.log(windows.length ? lines.join("\n") : "No complete attempt windows");
    console.log(`${phases.length} phase windows (use --out for individual slices)`);
    if (values.out)
      writeFileSync(
        values.out,
        JSON.stringify(
          { trace, windows, byWindow: Object.fromEntries(byWindow), phases, byPhase },
          null,
          2,
        ) + "\n",
      );
  },
  summary: async () => printSummary(read(positionals[1])),

  profile: async () => {
    const sub = profileCommands[positionals[1] ?? ""];
    if (sub === undefined) fail("Usage: perf.ts profile generate|check-apk|device|status");
    else await sub();
  },

  compare: async () => {
    const before = read(positionals[1]);
    const after = read(positionals[2]);
    console.log(`Before: ${describeRun(before)}\n\nAfter: ${describeRun(after)}\n`);
    if (before.run !== null && after.run !== null)
      for (const warning of comparability(before.run, after.run))
        console.log(`WARNING: ${warning}`);
    console.log(
      `\n${formatComparison(compareSummaries(summarize(before.steps), summarize(after.steps)))}`,
    );
    const memory = compareMemory(before.memory, after.memory);
    if (memory.length > 0)
      console.log(`\nRetained memory at each scenario's end:\n\n${formatMemoryComparison(memory)}`);
    for (const [label, results] of [
      ["before", before],
      ["after", after],
    ] as const) {
      const growth = memoryGrowth(results);
      if (growth.length > 0)
        console.log(`\nGrowth over the soak cycles, ${label}:\n\n${formatGrowth(growth)}`);
    }
  },
};

const printSummary = (results: Results): void => {
  console.log(`${describeRun(results)}\n`);
  const rows = summarize(results.steps);
  console.log(formatSummary(rows));
  console.log(`\nWhere the kept frames' time went (mean / p90 ms):\n\n${formatFrameParts(rows)}`);
  const phases = formatPhases(rows);
  if (phases !== "") console.log(`\n${phases}`);
  const wakeups = formatWakeups(rows);
  if (wakeups !== "")
    console.log(`\nWake-ups with the screen off (median / p90 per minute):\n\n${wakeups}`);
  for (const [measure, label] of [
    ["cold", "Cold launch"],
    ["warm", "Warm launch"],
  ] as const) {
    const launches = results.steps.flatMap((step) =>
      step.measure !== measure || step.launch?.totalTimeMs == null ? [] : [step.launch.totalTimeMs],
    );
    if (launches.length > 0)
      console.log(
        `\n${label} (am start -W TotalTime): median ${median(launches)} ms over ${launches.length}`,
      );
  }
  if (results.memory.length > 0) {
    console.log(
      "\n| Scenario | Variant | PSS MB | RSS MB | Java heap MB | Native heap MB | Graphics MB |",
    );
    console.log("| --- | --- | ---: | ---: | ---: | ---: | ---: |");
    for (const memory of results.memory)
      console.log(
        `| ${memory.scenario}${
          memory.iteration === undefined ? "" : ` (after ${memory.iteration})`
        } | ${memory.variant} | ${mb(memory.totalPssKb)} | ${mb(memory.totalRssKb)} | ${mb(
          memory.javaHeapKb,
        )} | ${mb(memory.nativeHeapKb)} | ${mb(memory.graphicsKb)} |`,
      );
  }
  const growth = memoryGrowth(results);
  if (growth.length > 0)
    console.log(
      `\nGrowth over the soak cycles (the second half is what the later cycles added):\n\n${formatGrowth(
        growth,
      )}`,
    );
  for (const error of results.errors)
    console.log(`\nNot measured: ${error.scenario} (${error.variant}): ${error.message}`);
};

/** The commands that measure: one at a time on the PC (#2258). */
const MEASURING = new Set(["run", "ab", "emulator-check"]);

const name = positionals[0] ?? "";
const action = commands[name];
if (action === undefined)
  fail(
    `Usage: node scripts/perf/perf.ts scenarios|doctor|run|ab|emulator-check|interaction-window|interactions|summary|compare|profile (see the header of ${fileURLToPath(import.meta.url)})`,
  );
else if (!MEASURING.has(name) || values["dry-run"] || values["read-only"]) await action();
else {
  const args = process.argv.slice(2).filter((arg) => arg !== "--again");
  const files = [values.apk, values.a, values.b].filter((file) => file !== undefined);
  const result = await queued(
    {
      key: measurementKey(args, files),
      what: `perf.ts ${args.join(" ")}`,
      again: values.again,
      log: (line) => console.log(line),
    },
    async () => (await action()) ?? { out: "", report: "" },
  );
  if (result.reused) {
    if (result.report !== "") console.log(result.report);
    else if (name === "run" && existsSync(result.out)) printSummary(read(result.out));
    if (/^FAIL$/m.test(result.report)) process.exitCode = 1;
  }
}
