// The results file (docs/performance/README.md, "Results file"): JSON Lines, one record
// per line, written as the run goes so an interrupted run keeps what it measured.
import type { PerfMeta } from "../../packages/core/src/index.ts";
import type { AmStart, GfxFrame, Meminfo } from "./device.ts";
import type { StepRecord } from "./metrics.ts";

/** A token belongs to a single frame across the entire step, including unidentified windows. */
export function repeatedTokens(tokens: readonly (string | undefined)[]): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const token of tokens) {
    if (!token) continue;
    if (seen.has(token)) repeated.add(token);
    seen.add(token);
  }
  return repeated;
}

export function stepPresentations(frames: readonly GfxFrame[], traced: boolean) {
  const repeated = repeatedTokens(frames.map((frame) => frame.vsyncId));
  const displayFrames = [];
  const pendingFrames = [];
  for (const { vsyncId: token, window, completedMs, deadlineMs, presentation } of frames) {
    if (!token || repeated.has(token)) continue;
    if (presentation) displayFrames.push({ ...presentation, completedMs, deadlineMs });
    else if (traced) pendingFrames.push({ token, window, completedMs, deadlineMs });
  }
  return { displayFrames, ...(traced ? { pendingFrames } : {}) };
}

/** The run's first record: what was measured, on what, with what. */
export interface RunRecord {
  readonly type: "run";
  readonly schema: 1;
  readonly run: string;
  readonly label: string;
  readonly startedAt: string;
  readonly dryRun: boolean;
  readonly runner: Readonly<Record<string, unknown>>;
  readonly apk: {
    readonly package: string;
    readonly versionName: string | null;
    readonly versionCode: number | null;
    readonly lastUpdateTime: string | null;
    readonly commit: string | null;
    readonly file: { readonly path: string; readonly sha256: string } | null;
  };
  readonly device: {
    readonly serial: string;
    readonly manufacturer: string | null;
    readonly model: string | null;
    readonly android: string | null;
    readonly sdk: number | null;
    readonly fingerprint: string | null;
  };
  readonly display: {
    readonly refreshRateHz: number | null;
    readonly peakRefreshRate: string | null;
    readonly minRefreshRate: string | null;
    readonly refreshRateMode: string | null;
  };
  readonly animationScales: Readonly<Record<string, string | null>>;
  readonly compilation: { readonly status: string; readonly reason: string | null } | null;
  /**
   * With `--compile baseline` (#317): profileinstaller's result and the size of the profile the
   * APK was compiled with.
   */
  readonly artProfile?: {
    readonly install: string;
    readonly classes: number;
    readonly methods: number;
  } | null;
  readonly perfBuild: boolean;
  readonly library: Readonly<
    Record<
      "tracks" | "playlists" | "playlistItems" | "largestPlaylist" | "playEvents",
      number | null
    >
  >;
  readonly importLink: string | null;
  readonly app: PerfMeta | null;
  readonly thermalStatus: number | null;
  readonly manual: Readonly<Record<string, string>>;
}

export type MeasuredStep = StepRecord & {
  readonly flushComplete?: boolean | null;
  /** Native activation through the committed selection. */
  readonly selectionLatencyMs?: number;
  readonly interactionMarks?: readonly string[];
  readonly inputLoads?: readonly string[];
  /** Performed a single tap. A drag can open a panel before the lift. */
  readonly singleTap?: boolean;
  /** Runner saw every touch of a burst anchored on its last input. */
  readonly completeBurst?: boolean;
  /** Gap between Next and Open, and queue sync to Open (ms). */
  readonly skipToOpen?: { tapsMs: number; syncedMs: number };
  readonly nativeLift?: { downMs: number; liftMs: number; handlerMs: number };
  /** Both ends of a viewport revision on the JS clock. A missing end remains visible. */
  readonly viewportMarks?: readonly { name: string; at: number; detail: string }[];
  /** Only for --perfetto. A frame token without a display clock needs the trace's surface match. */
  readonly pendingFrames?: readonly {
    token: string;
    window: string | null;
    completedMs: number;
    deadlineMs: number | null;
  }[];
  readonly displayFrames?: readonly {
    token: string;
    atMs: number;
    completedMs: number;
    deadlineMs: number | null;
  }[];
  readonly launch?: AmStart;
  readonly appStartup?: Readonly<Record<string, number>>;
  readonly importProgress?: {
    readonly running: boolean;
    readonly done: unknown;
    readonly total: unknown;
    /** Progress notifications sent since launch (paced, #308). */
    readonly progressShown?: unknown;
  };
  /**
   * The shared Library queries' counters at the step's flush, since launch
   * (Core's `LibraryQueryStats`): reads, shared, paused, discarded, evicted,
   * entries, retained, consumers.
   */
  readonly libraryQueries?: Readonly<Record<string, unknown>>;
  /** Cumulative JS hold time and call count, including reads below the slow log threshold. */
  readonly libraryReads?: Readonly<Record<string, unknown>>;
  /** Search's index counters at the step's flush, since launch (Core's `SearchCatalogStats`). */
  readonly search?: Readonly<Record<string, unknown>>;
  /**
   * What playlist reads and edits cost since launch (#308,
   * `apps/mobile/src/library/db/playlistWork.ts`): `listReads`, `notifiedAll`,
   * and `decoded`, `summarized`, `pageReads`, `appends`, `notified`, each as
   * `.affected` (the playlists imports fill) and `.unrelated` (the others).
   */
  readonly playlistWork?: Readonly<Record<string, unknown>>;
  /** Subscribers to the playback stores and the sheet at the step's flush. */
  readonly listeners?: Readonly<Record<string, unknown>>;
  /** Hermes's used heap in bytes at the step's flush, when it reports it. */
  readonly jsHeapUsed?: number;
};

export type MemoryRecord = Meminfo & {
  readonly type: "memory";
  readonly run: string;
  readonly scenario: string;
  readonly variant: string;
  /**
   * The measured iterations done when it was read, for a scenario that reads
   * memory over its iterations (`memorySamples`); 0 is before the first.
   */
  readonly iteration?: number;
};

export interface ErrorRecord {
  readonly type: "error";
  readonly run: string;
  readonly scenario: string;
  readonly variant: string;
  readonly message: string;
}

export interface TraceRecord {
  readonly type: "trace";
  readonly run: string;
  readonly name: string;
  readonly file: string;
}

export interface EndRecord {
  readonly type: "end";
  readonly run: string;
  readonly finishedAt: string;
  readonly thermalStatus: number | null;
}

export interface Results {
  readonly run: RunRecord | null;
  readonly steps: MeasuredStep[];
  readonly memory: MemoryRecord[];
  readonly errors: ErrorRecord[];
  readonly traces: TraceRecord[];
  readonly end: EndRecord | null;
}

const differs = (label: string, before: unknown, after: unknown, unit = ""): string[] =>
  before === after ? [] : [`${label}: ${String(before)}${unit}, then ${String(after)}${unit}.`];

/** A Library count that moved by more than 1%. */
const grew = (label: string, before: number | null, after: number | null): string[] =>
  before === null || after === null || Math.abs(after - before) <= Math.max(1, before * 0.01)
    ? []
    : [`${label}: ${before}, then ${after}.`];

/** The glass a perf build drew with: its probe (#316) and the owner's glass settings. */
const glassOf = (run: RunRecord): { probe: string | null; settings: string | null } => {
  const meta = run.app ?? {};
  const probe = meta["glass.probe"];
  const settings = ["blur", "refraction", "tint", "rim"]
    .filter((key) => meta[`glass.${key}`] !== undefined)
    .map((key) => `${key} ${String(meta[`glass.${key}`])}`);
  return {
    probe: typeof probe === "string" ? probe : null,
    settings: settings.length === 0 ? null : settings.join(", "),
  };
};

/** Whether a perf build was bundled with the React Compiler (#728); unknown before it said. */
export const reactCompilerOf = (run: RunRecord): string => {
  const on = run.app?.reactCompiler;
  return typeof on === "boolean" ? (on ? "on" : "off") : "unknown";
};

/**
 * What makes [before] and [after] not like for like: another phone, refresh rate,
 * compiler filter, animation scales, Library size, build kind, React Compiler,
 * glass. Empty when they compare. A glass probe comparison is meant to differ in
 * the probe alone, and the React Compiler comparison in the compiler alone.
 */
export const comparability = (before: RunRecord, after: RunRecord): string[] => [
  ...(before.device.model === after.device.model
    ? differs("Android build", before.device.fingerprint, after.device.fingerprint)
    : [`Different phones: ${before.device.model}, then ${after.device.model}.`]),
  ...differs("Refresh rate", before.display.refreshRateHz, after.display.refreshRateHz, " Hz"),
  ...differs("Motion smoothness", before.display.refreshRateMode, after.display.refreshRateMode),
  ...differs("Compiler filter", before.compilation?.status, after.compilation?.status),
  ...differs(
    "Animation scales",
    JSON.stringify(before.animationScales),
    JSON.stringify(after.animationScales),
  ),
  ...grew("Library songs", before.library.tracks, after.library.tracks),
  ...grew("Playlist entries", before.library.playlistItems, after.library.playlistItems),
  ...grew("Play history", before.library.playEvents, after.library.playEvents),
  ...differs("Playlist fixture", before.runner.playlist ?? null, after.runner.playlist ?? null),
  ...differs(
    "Music playing",
    before.runner.playing === true ? "yes" : "no",
    after.runner.playing === true ? "yes" : "no",
  ),
  ...differs("Perf build", before.perfBuild ? "yes" : "no", after.perfBuild ? "yes" : "no"),
  ...differs(
    "Payload size audit",
    before.app?.payloadBytes === true,
    after.app?.payloadBytes === true,
  ),
  ...(reactCompilerOf(before) === "on" || reactCompilerOf(after) === "on"
    ? differs("React Compiler", reactCompilerOf(before), reactCompilerOf(after))
    : []),
  ...differs("Glass probe", glassOf(before).probe, glassOf(after).probe),
  ...differs("Glass settings", glassOf(before).settings, glassOf(after).settings),
  ...(before.dryRun || after.dryRun
    ? ["A dry run's numbers are simulated: don't compare them."]
    : []),
];

/** A results file's records by type. Several runs in one file read as the first run's metadata. */
export const readResults = (text: string): Results => {
  const results: Results = { run: null, steps: [], memory: [], errors: [], traces: [], end: null };
  let run: RunRecord | null = null;
  let end: EndRecord | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    const record = JSON.parse(line) as { type: string };
    switch (record.type) {
      case "run":
        run ??= record as RunRecord;
        break;
      case "step":
        results.steps.push(record as MeasuredStep);
        break;
      case "memory":
        results.memory.push(record as MemoryRecord);
        break;
      case "error":
        results.errors.push(record as ErrorRecord);
        break;
      case "trace":
        results.traces.push(record as TraceRecord);
        break;
      case "end":
        end = record as EndRecord;
        break;
    }
  }
  return { ...results, run, end };
};
