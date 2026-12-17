import {
  assessInteractions,
  compareInteractions,
  type InteractionAttempt,
} from "../../packages/core/src/index.ts";

import type { MeasuredStep } from "./results.ts";

/** Synchronized trace export. Timestamps use one monotonic clock within a window.
 * A token identifies the particular surface frame containing the actionable content. */
export interface TraceWindow {
  readonly run: string;
  readonly action: string;
  readonly intended: number;
  readonly events: readonly {
    id: string;
    inputMs: number;
    readyMs?: number;
    token?: string;
    outcome?: "cancelled" | "superseded" | "failed";
    proxy?: { clock: "draw" | "js"; atMs: number };
  }[];
  readonly frames: readonly {
    token: string;
    presentedMs: number;
    completedMs?: number;
    deadlineMs: number;
  }[];
}

export function resolveAttempts(window: TraceWindow): InteractionAttempt[] {
  const frames = new Map(window.frames.map((f) => [f.token, f]));
  if (
    frames.size !== window.frames.length ||
    window.frames.some(
      (f) => !f.token || !Number.isFinite(f.presentedMs) || !Number.isFinite(f.deadlineMs),
    )
  )
    throw new Error("Invalid or ambiguous surface frame");
  if (!Number.isSafeInteger(window.intended) || window.events.length !== window.intended)
    throw new Error("Incomplete input ledger");
  return window.events.map(
    ({ id, inputMs, readyMs, token, outcome, proxy }): InteractionAttempt => {
      if (outcome !== undefined) return { id, outcome };
      const frame = token ? frames.get(token) : undefined;
      if (readyMs === undefined || (!frame && !proxy)) return { id, outcome: "missing" };
      if (!frame && proxy?.clock !== "draw" && proxy?.clock !== "js")
        throw new Error("Unknown fallback clock");
      return {
        id,
        inputMs,
        readyMs,
        outcome: "presented",
        clock: frame ? "native" : proxy!.clock,
        presentedMs: frame?.presentedMs ?? proxy!.atMs,
      };
    },
  );
}

interface TraceArm {
  readonly build: string;
  readonly device: string;
  readonly hz: number;
  readonly fixture: string;
  readonly load: string;
  readonly windows: readonly TraceWindow[];
}

function summarizeArm(arm: TraceArm, action: string) {
  const windows = arm.windows.filter((w) => w.action === action);
  const attempts: InteractionAttempt[] = [];
  let frames = 0,
    late = 0;
  const runs = windows.map((w) => {
    const resolved = resolveAttempts(w);
    attempts.push(
      ...resolved.map((a) => ({ ...a, id: a.id ? JSON.stringify([w.run, a.id]) : "" })),
    );
    const misses = w.frames.filter((f) => (f.completedMs ?? f.presentedMs) > f.deadlineMs).length;
    frames += w.frames.length;
    late += misses;
    return {
      run: w.run,
      intended: w.intended,
      frames: w.frames.length,
      late: misses,
      ...assessInteractions(resolved),
    };
  });
  const valid =
    runs.length >= 3 &&
    new Set(runs.map((r) => r.run)).size === runs.length &&
    runs.every((r) => r.run && r.frames > 0 && r.eligible > 0 && r.invalid === 0);
  return { attempts, report: { runs, frames, late, valid } };
}

/** This verdict covers the requested actions only. The full release also needs audio, memory and phone evidence. */
export function compareRuns(
  plan: Readonly<Record<string, "warm" | "first" | "launch">>,
  before: TraceArm,
  after: TraceArm,
) {
  const matched =
    !!before.build &&
    !!after.build &&
    before.build !== after.build &&
    (["device", "fixture", "load", "hz"] as const).every(
      (k) => !!before[k] && before[k] === after[k],
    );
  const rows = Object.entries(plan).map(([action, kind]) => {
    if (!action || !["warm", "first", "launch"].includes(kind))
      throw new Error("Invalid action plan");
    const a = summarizeArm(before, action);
    const b = summarizeArm(after, action);
    const result = compareInteractions(a.attempts, b.attempts, kind, before.hz);
    const paired =
      a.report.runs.length === b.report.runs.length &&
      a.report.runs.every((r) =>
        b.report.runs.some((s) => s.run === r.run && s.intended === r.intended),
      );
    // A contract pass alone can be a tie. Keep the control's observed variation and signed
    // paired differences available to the independent KEEP / REVERT review.
    const medians = a.report.runs.flatMap((control) => {
      const other = b.report.runs.find((r) => r.run === control.run);
      if (control.p50Ms === null || !other || other.p50Ms === null) return [];
      return [
        {
          run: control.run,
          controlMs: control.p50Ms,
          candidateMs: other.p50Ms,
          deltaMs: other.p50Ms - control.p50Ms,
        },
      ];
    });
    const values = medians.map((row) => row.controlMs);
    const pairedMedians =
      matched &&
      paired &&
      a.report.valid &&
      b.report.valid &&
      medians.length === a.report.runs.length
        ? {
            controlRangeMs: [Math.min(...values), Math.max(...values)],
            medianDeltaMs: medians.map((row) => row.deltaMs).toSorted((x, y) => x - y)[
              Math.ceil(medians.length / 2) - 1
            ]!,
            paired: medians,
          }
        : null;
    const eligible = Math.min(result.baseline.eligible, result.candidate.eligible);
    return {
      action,
      pairedMedians,
      sampleCounts: {
        ticketMinimum: eligible >= 100,
        coreMinimum: eligible >= (kind === "warm" ? 1000 : 100),
      },
      kind,
      ...result,
      before: a.report,
      after: b.report,
      pass:
        matched &&
        paired &&
        a.report.valid &&
        b.report.valid &&
        result.pass &&
        b.report.late * 100 < b.report.frames,
    };
  });
  return { matched, rows, pass: rows.length > 0 && rows.every((r) => r.pass) };
}

/** A single-gesture scenario has an intended attempt even if the app emitted no marks.
 * Match Android FrameMetrics to the same completed frame, never to the nearest queued draw.
 * A later readiness callback requires independent trace evidence of a later usable frame. */
export function windowFromSteps(
  run: string,
  action: string,
  steps: readonly (Pick<
    MeasuredStep,
    | "interactionMarks"
    | "displayFrames"
    | "flushComplete"
    | "nativeLift"
    | "singleTap"
    | "completeBurst"
  > & { touchAt?: number | null; scenario?: string })[],
): TraceWindow {
  const frames: TraceWindow["frames"][number][] = [];
  const events: TraceWindow["events"][number][] = [];
  for (const [i, step] of steps.entries()) {
    const lift = step.nativeLift;
    const marks = (step.interactionMarks ?? [])
      .map((raw) => JSON.parse(raw))
      .filter((m) => m.kind === action)
      .filter(
        (m) =>
          step.scenario !== "rapid-tabs" ||
          (step.completeBurst &&
            lift &&
            step.touchAt === lift.downMs &&
            lift.downMs <= lift.liftMs &&
            lift.liftMs <= lift.handlerMs &&
            m.origin === "lift" &&
            m.inputMs === lift.liftMs),
      );
    const displayed = step.displayFrames ?? [];
    for (const f of displayed) {
      if (f.deadlineMs !== null)
        frames.push({
          token: i + ":" + f.token,
          completedMs: f.completedMs,
          presentedMs: f.atMs,
          deadlineMs: f.deadlineMs,
        });
    }
    if (!step.flushComplete || marks.length !== 1) {
      events.push({ id: i + ":missing", inputMs: 0 });
      continue;
    }
    const m = marks[0];
    const traced =
      (step.singleTap || (step.scenario === "now-playing-immediate" && step.completeBurst)) &&
      m.origin === "fallback" &&
      lift &&
      lift.downMs === step.touchAt &&
      lift.downMs <= lift.liftMs &&
      lift.liftMs <= lift.handlerMs &&
      lift.handlerMs <= m.contentMs
        ? lift
        : undefined;
    const base = { id: i + ":" + m.id, inputMs: traced?.liftMs ?? m.inputMs };
    if (m.outcome !== "settled") {
      events.push({
        ...base,
        outcome:
          m.outcome === "superseded"
            ? "superseded"
            : m.outcome === "cancelled"
              ? "cancelled"
              : "failed",
      });
      continue;
    }
    if (!Number.isFinite(m.contentMs) || (!traced && !["hold", "lift"].includes(m.origin))) {
      events.push(base);
      continue;
    }
    const readyMs = m.contentMs;
    const matching = displayed.filter(
      (f) => f.completedMs === m.drawMs && readyMs <= f.completedMs,
    );
    const frame = matching.length === 1 ? matching[0] : undefined;
    if (frame) events.push({ ...base, readyMs, token: i + ":" + frame.token });
    else if (Number.isFinite(m.drawMs))
      events.push({ ...base, readyMs, proxy: { clock: "draw", atMs: m.drawMs } });
    else if (Number.isFinite(m.jsFrameMs))
      events.push({ ...base, readyMs, proxy: { clock: "js", atMs: m.jsFrameMs } });
    else events.push(base);
  }
  return { run, action, intended: steps.length, events, frames };
}
