// Where an interaction's time went, read from a Perfetto trace the runner took (`run --perfetto`,
// #2246). Each attempt is a window on the trace's clock: from the input (or a hold's delay
// elapsing) to the frame it was judged on. Within it, this sums what the app's threads did: the
// UI thread's frames and their measure/layout and draw recording, its waits on the RenderThread,
// its binder calls (SurfaceFlinger, system_server's WindowManager and others), time it sat ready
// to run without a CPU, the RenderThread's drawing, the JS thread's running time, and GC. Anything
// the trace shows no slice for (JS↔Kotlin serialization has none) stays out of it: name it an
// assumption, never a measurement.
//   node scripts/perf/perf.ts attribute <results.jsonl> <app log> [--out <attribution.json>]
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { surfaceTitle } from "./device.ts";
import { repeatedTokens, type MeasuredStep, type Results } from "./results.ts";
import { handlerPhases, KIND_OF } from "./armReport.ts";
import { resolveAttempts, windowFromSteps } from "./interactionRuns.ts";

/** One attempt's window, in ms on CLOCK_MONOTONIC (the runner's `touchAt` clock). */
export interface AttemptWindow {
  readonly id: string;
  readonly startMs: number;
  readonly endMs: number;
}

/** The categories a window's time is split into, in report order. */
export const CATEGORIES = [
  "uiFrames",
  "uiMeasureLayout",
  "uiDrawRecord",
  "uiWaitRenderThread",
  "uiBinderSurfaceFlinger",
  "uiBinderWindowManager",
  "uiBinderSystemServer",
  "uiBinderOther",
  "uiRunnable",
  "renderThread",
  "jsRunning",
  "jsMonitorContention",
  "gc",
] as const;
export type Category = (typeof CATEGORIES)[number];

/** What each category means, for the report. */
export const CATEGORY_LABELS: Readonly<Record<Category, string>> = {
  uiFrames: "UI thread Choreographer frames (input, animation, traversal)",
  uiMeasureLayout: "UI thread measure + layout",
  uiDrawRecord: "UI thread draw recording",
  uiWaitRenderThread: "UI thread waiting on the RenderThread (postAndWait / syncFrameState)",
  uiBinderSurfaceFlinger: "UI thread binder → SurfaceFlinger",
  uiBinderWindowManager: "UI thread binder → named WindowManager or window session",
  uiBinderSystemServer: "UI thread binder → other or unidentified system_server calls",
  uiBinderOther: "UI thread binder → other processes",
  uiRunnable: "UI thread runnable without a CPU (scheduler delay)",
  renderThread: "RenderThread drawing (DrawFrames)",
  jsRunning: "JS thread running",
  jsMonitorContention: "JS thread blocked on a Java monitor",
  gc: "GC on the heap daemon (concurrent)",
};

/** The query for [windows]: one row per window and category with its clipped milliseconds. */
export const attributionSql = (
  pkg: string,
  windows: readonly AttemptWindow[],
  bootMinusMonoNs: number,
): string => {
  const values = windows
    .map(
      (w, i) =>
        `(${i}, ${Math.round(w.startMs * 1e6 + bootMinusMonoNs)}, ${Math.round(w.endMs * 1e6 + bootMinusMonoNs)})`,
    )
    .join(",\n    ");
  const quoted = pkg.replaceAll("'", "''");
  return `INCLUDE PERFETTO MODULE android.binder;
CREATE PERFETTO TABLE w AS SELECT column1 AS wid, column2 AS ws, column3 AS we FROM (VALUES
    ${values});
CREATE PERFETTO TABLE app AS SELECT upid FROM process WHERE name = '${quoted}';
CREATE PERFETTO TABLE threads AS
  SELECT utid, CASE
    WHEN thread.tid = process.pid THEN 'ui'
    WHEN thread.name = 'RenderThread' THEN 'render'
    WHEN thread.name GLOB 'mqt_*js' THEN 'js'
    WHEN thread.name = 'HeapTaskDaemon' THEN 'gc'
    ELSE 'other' END AS role
  FROM thread JOIN process USING (upid) WHERE upid IN (SELECT upid FROM app);
CREATE PERFETTO TABLE s AS
  SELECT slice.id, slice.ts, slice.dur, slice.name, slice.depth, threads.role
  FROM slice JOIN thread_track ON slice.track_id = thread_track.id JOIN threads USING (utid)
  WHERE threads.role != 'other';
CREATE PERFETTO TABLE clipped AS
  SELECT w.wid, s.id, s.name, s.depth, s.role,
    MAX(0, MIN(s.ts + s.dur, w.we) - MAX(s.ts, w.ws)) AS ns
  FROM w JOIN s ON s.ts < w.we AND s.ts + s.dur > w.ws;
CREATE PERFETTO TABLE binder AS
  SELECT w.wid, b.server_process, b.aidl_name,
    MAX(0, MIN(b.client_ts + b.client_dur, w.we) - MAX(b.client_ts, w.ws)) AS ns
  FROM w JOIN android_binder_txns b
    ON b.client_ts < w.we AND b.client_ts + b.client_dur > w.ws
  WHERE b.client_upid IN (SELECT upid FROM app)
    AND b.client_utid IN (SELECT utid FROM threads WHERE role = 'ui');
SELECT wid, category, ROUND(SUM(ns) / 1e6, 2) AS ms FROM (
  SELECT wid, 'uiFrames' AS category, ns FROM clipped WHERE role = 'ui' AND depth = 0 AND name GLOB 'Choreographer#doFrame*'
  UNION ALL SELECT wid, 'uiMeasureLayout', ns FROM clipped WHERE role = 'ui' AND name IN ('measure', 'layout')
  UNION ALL SELECT wid, 'uiDrawRecord', ns FROM clipped WHERE role = 'ui' AND (name = 'draw' OR name GLOB 'Record View#draw*')
  UNION ALL SELECT wid, 'uiWaitRenderThread', ns FROM clipped WHERE role = 'ui' AND name IN ('postAndWait', 'syncFrameState')
  UNION ALL SELECT wid, 'renderThread', ns FROM clipped WHERE role = 'render' AND depth = 0 AND name GLOB 'DrawFrame*'
  UNION ALL SELECT wid, 'jsMonitorContention', ns FROM clipped WHERE role = 'js' AND name GLOB '*monitor contention*'
  UNION ALL SELECT wid, 'gc', ns FROM clipped WHERE role = 'gc' AND depth = 0 AND name GLOB '*GC*'
  UNION ALL SELECT wid, CASE
      WHEN server_process GLOB '*surfaceflinger' THEN 'uiBinderSurfaceFlinger'
      WHEN server_process = 'system_server' AND
        (aidl_name GLOB '*IWindowSession::*' OR aidl_name GLOB '*IWindowManager::*')
        THEN 'uiBinderWindowManager'
      WHEN server_process = 'system_server' THEN 'uiBinderSystemServer'
      ELSE 'uiBinderOther' END, ns FROM binder
  UNION ALL SELECT w.wid, CASE WHEN threads.role = 'ui' THEN 'uiRunnable' ELSE 'jsRunning' END,
      MAX(0, MIN(ts.ts + ts.dur, w.we) - MAX(ts.ts, w.ws))
    FROM w JOIN thread_state ts ON ts.ts < w.we AND ts.ts + ts.dur > w.ws
    JOIN threads USING (utid)
    WHERE (threads.role = 'ui' AND ts.state IN ('R', 'R+'))
       OR (threads.role = 'js' AND ts.state = 'Running')
) GROUP BY wid, category ORDER BY wid, category;`;
};

/** trace_processor_shell's CSV for `attributionSql`: milliseconds per window and category. */
export const parseAttribution = (
  csv: string,
  windows: readonly AttemptWindow[],
): Map<string, Record<Category, number>> => {
  const out = new Map<string, Record<Category, number>>();
  for (const w of windows)
    out.set(w.id, Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>);
  for (const line of csv.split(/\r?\n/)) {
    const match = /^(\d+),"([A-Za-z]+)",([\d.]+)$/.exec(line.trim());
    if (match === null) continue;
    const window = windows[Number(match[1])];
    const category = match[2] as Category;
    if (window === undefined || !CATEGORIES.includes(category)) continue;
    out.get(window.id)![category] = Number(match[3]);
  }
  return out;
};

/** BOOTTIME minus MONOTONIC in ns, from the trace's first clock snapshot's CSV. */
export const parseClockOffset = (csv: string): number => {
  const clocks = new Map<string, number>();
  for (const line of csv.split(/\r?\n/)) {
    const match = /^"([A-Z_]+)",(-?\d+)$/.exec(line.trim());
    if (match !== null) clocks.set(match[1]!, Number(match[2]));
  }
  const boot = clocks.get("BOOTTIME");
  const mono = clocks.get("MONOTONIC");
  if (boot === undefined || mono === undefined) throw new Error("The trace has no clock snapshot");
  return boot - mono;
};

/** The trace processor Perfetto's Python package downloaded, unless TRACE_PROCESSOR names one. */
const traceProcessor = (): string => {
  if (process.env.TRACE_PROCESSOR) return process.env.TRACE_PROCESSOR;
  const dir = join(homedir(), ".local", "share", "perfetto", "prebuilts");
  const found = readdirSync(dir).find((name) => name.startsWith("trace_processor_shell"));
  if (found === undefined) throw new Error(`No trace_processor_shell in ${dir}`);
  return join(dir, found);
};

const query = (trace: string, sql: string): string =>
  execFileSync(traceProcessor(), ["-Q", sql, trace], {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });

const clockOffset = (trace: string) =>
  parseClockOffset(
    query(
      trace,
      "SELECT clock_name, clock_value FROM clock_snapshot WHERE snapshot_id = (SELECT MIN(snapshot_id) FROM clock_snapshot)",
    ),
  );

/** The compositor's finish timestamp for each app surface it actually presented. Neither
 * the app's buffer completion nor a different buffer displayed nearby is a substitute. */
const displaysSql = (pkg: string) => `
SELECT app.surface_frame_token AS token, app.layer_name AS layer, sf.ts + sf.dur AS display_ns
FROM actual_frame_timeline_slice app
JOIN process p ON p.upid=app.upid
JOIN actual_frame_timeline_slice sf ON sf.display_frame_token=app.display_frame_token
JOIN process compositor ON compositor.upid=sf.upid
WHERE p.name='${pkg.replaceAll("'", "''")}' AND compositor.name='/system/bin/surfaceflinger'
  AND app.surface_frame_token>0 AND sf.surface_frame_token IS NULL
  AND app.dur>0 AND sf.dur>0
  AND app.present_type IN ('On-time Present','Early Present','Late Present')
  AND sf.present_type IN ('On-time Present','Early Present','Late Present')
UNION ALL
SELECT -1, s.name, s.ts
FROM slice s JOIN thread_track tr ON tr.id=s.track_id
JOIN thread t ON t.utid=tr.utid JOIN process p ON p.upid=t.upid
WHERE p.name='${pkg.replaceAll("'", "''")}' AND t.tid=p.pid AND s.name GLOB 'WaveLift:*'`;

/** MotionEvent times use MONOTONIC. Only the trace slice timestamp needs clock conversion. */
export function correlateLift(
  downMs: number | null,
  csv: string,
  offsetNs: number,
): MeasuredStep["nativeLift"] {
  if (downMs === null) return;
  const rows = csv.split(/\r?\n/).flatMap((line) => {
    const match = /^-1,"WaveLift:(\d+):(\d+)",(\d+)$/.exec(line.trim());
    if (!match || Number(match[1]) !== downMs) return [];
    return [{ downMs, liftMs: Number(match[2]), handlerMs: (Number(match[3]) - offsetNs) / 1e6 }];
  });
  const found = rows[0];
  if (rows.length === 1 && found && downMs <= found.liftMs && found.liftMs <= found.handlerMs)
    return found;
}

/** Reject repeated tokens on either side of a surface join. A timestamp alone does not prove
 * the frame had usable content. The interaction ledger separately checks readiness and input. */
export const correlateFrames = (
  pending: NonNullable<MeasuredStep["pendingFrames"]>,
  csv: string,
  bootMinusMonoNs: number,
): NonNullable<MeasuredStep["displayFrames"]> => {
  const byToken = new Map<string, { layer: string; atMs: number } | null>();
  for (const line of csv.split(/\r?\n/)) {
    const row = line.trim();
    const token = /^(\d+)(?:,|$)/.exec(row)?.[1];
    if (!token) continue;
    // Even an unreadable second row makes the first match ambiguous.
    const duplicate = byToken.has(token);
    byToken.set(token, null);
    if (duplicate) continue;
    const match = /^\d+,"([^"]+)",(\d+)$/.exec(row);
    if (!match) continue;
    const layer = match[1]!.replace(/^TX - /, "").replace(/#\d+$/, "");
    const displayNs = Number(match[2]);
    if (!Number.isSafeInteger(displayNs)) continue;
    byToken.set(token, { layer, atMs: (displayNs - bootMinusMonoNs) / 1e6 });
  }
  const repeated = repeatedTokens(pending.map((frame) => frame.token));
  return pending.flatMap(({ token, window, completedMs, deadlineMs }) => {
    const match = byToken.get(token);
    if (
      !match ||
      repeated.has(token) ||
      match.atMs < completedMs ||
      match.layer !== surfaceTitle(window)
    )
      return [];
    return [{ token, completedMs, deadlineMs, atMs: match.atMs }];
  });
};

/** Resolve only steps with a corresponding trace from the same run, scenario and variant. */
export const withTraceDisplays = (data: Results): Results => {
  const pkg = data.run?.apk.package;
  // Older runs split direct and pending frames without checking for shared tokens.
  const steps = data.steps.map((step) => {
    const { displayFrames = [], pendingFrames = [] } = step;
    const repeated = repeatedTokens([...displayFrames, ...pendingFrames].map((f) => f.token));
    if (!repeated.size) return step;
    return {
      ...step,
      displayFrames: displayFrames.filter((f) => !repeated.has(f.token)),
      pendingFrames: pendingFrames.filter((f) => !repeated.has(f.token)),
    };
  });
  if (!pkg) return { ...data, steps };
  for (const trace of data.traces) {
    const matches = (s: MeasuredStep) =>
      (s.pendingFrames?.length ||
        ((s.singleTap || s.completeBurst) && s.interactionMarks?.length)) &&
      s.run === trace.run &&
      trace.name === `${s.run}-${s.scenario}-${s.variant}`;
    if (!steps.some(matches)) continue;
    const offset = clockOffset(trace.file);
    const csv = query(trace.file, displaysSql(pkg));
    for (const [i, step] of steps.entries()) {
      if (!matches(step)) continue;
      const displayFrames = [
        ...(step.displayFrames ?? []),
        ...correlateFrames(step.pendingFrames ?? [], csv, offset),
      ];
      const nativeLift =
        step.singleTap || step.completeBurst ? correlateLift(step.touchAt, csv, offset) : undefined;
      steps[i] = {
        ...step,
        displayFrames,
        pendingFrames: [],
        ...(nativeLift ? { nativeLift } : {}),
      };
    }
  }
  return { ...data, steps };
};

/** Each window's milliseconds per category, from [trace]. */
export const attribute = (
  trace: string,
  pkg: string,
  windows: readonly AttemptWindow[],
): Map<string, Record<Category, number>> => {
  if (windows.length === 0) return new Map();
  const offset = clockOffset(trace);
  return parseAttribution(query(trace, attributionSql(pkg, windows, offset)), windows);
};

/** A step as the runner recorded it: the touch on CLOCK_MONOTONIC and its latencies. */
export interface TracedStep {
  readonly scenario: string;
  readonly measure: string;
  readonly touchAt: number | null;
  readonly fromMarkAt?: number;
  readonly appStartup?: Readonly<Record<string, unknown>>;
  readonly responseMs: number | null;
}

/** The proxy intervals and the independently verified content-to-display interval can overlap. */
export const phaseWindows = (
  steps: readonly (TracedStep &
    Pick<MeasuredStep, "inputToJsMs" | "flushComplete" | "interactionMarks" | "displayFrames">)[],
): AttemptWindow[] => {
  const windows: AttemptWindow[] = [];
  for (const [i, step] of steps.entries()) {
    const action = step.scenario + "/" + step.measure;
    const add = (phase: string, startMs: number, endMs: number) => {
      if (endMs > startMs) windows.push({ id: action + "#" + i + "/" + phase, startMs, endMs });
    };
    const { input, processing } = handlerPhases(step);
    if (step.touchAt !== null && input !== null) add("input", step.touchAt, step.touchAt + input);
    const handler =
      step.touchAt !== null && input !== null ? step.touchAt + input : step.fromMarkAt;
    if (handler !== undefined && processing !== null)
      add("processing", handler, handler + processing);
    const kind = KIND_OF[action];
    if (!kind) continue;
    const attempt = resolveAttempts(windowFromSteps("trace", kind, [step]))[0];
    if (attempt?.outcome === "presented" && attempt.clock === "native")
      add("presentation", attempt.readyMs, attempt.presentedMs);
  }
  return windows;
};

/**
 * Each measured step's window: a hold from its delay elapsing to the menu's first frame (the app
 * log's line, after [warmupHolds] warm-up ones), a cold launch to Home content, a fling for the
 * configured observation period, other steps from their touch or typed mark to the response.
 * A step without both ends has no window.
 */
export const stepWindows = (
  steps: readonly TracedStep[],
  menus: readonly { delayMs: number; firstFrameMs: number }[],
  warmupHolds: number,
  observationMs?: number,
): AttemptWindow[] => {
  const held = menus.slice(warmupHolds);
  let hold = 0;
  return steps.flatMap((step, i): AttemptWindow[] => {
    const id = `${step.scenario}/${step.measure}#${i}`;
    if (step.scenario === "startup") {
      const startMs = step.appStartup?.["startup.startTime"];
      const endMs = step.appStartup?.["startup.contentAt"];
      return typeof startMs === "number" &&
        typeof endMs === "number" &&
        endMs > startMs &&
        step.appStartup?.["startup.contentCapped"] !== true
        ? [{ id, startMs, endMs }]
        : [];
    }
    if (step.scenario.startsWith("hold-")) {
      const menu = held[hold++];
      if (menu === undefined || step.touchAt === null) return [];
      const startMs = step.touchAt + menu.delayMs;
      return [{ id, startMs, endMs: startMs + menu.firstFrameMs }];
    }
    const startMs = step.touchAt ?? step.fromMarkAt;
    const duration = step.measure.startsWith("fling-") ? observationMs : step.responseMs;
    return startMs !== undefined && duration != null && duration > 0
      ? [{ id, startMs, endMs: startMs + duration }]
      : [];
  });
};
