// The A/B comparison of `perf.ts ab` (#2258, docs/agents/emulator-checks.md): two builds measured
// in alternating rounds on one emulator, compared per interaction by the work it cost each
// thread and by its time to first content, with a significance call. Dropped frames are a
// secondary number: they move only once work crosses the frame budget, while work moves first.
import type { StepRecord } from "./metrics.ts";

/** What one measured step gives the comparison; a value is null when the step didn't record it. */
export interface AbSample {
  readonly frameUiMs: number | null;
  readonly frameRenderMs: number | null;
  readonly maxFrameMs: number | null;
  readonly uiMs: number | null;
  readonly renderMs: number | null;
  readonly jsMs: number | null;
  readonly processMs: number | null;
  readonly firstContentMs: number | null;
  /** The first content without the interaction mark: the expected mark's, else the first frame. */
  readonly unmarkedContentMs: number | null;
  /** Whether [firstContentMs] came from the interaction mark. */
  readonly contentMarked: boolean;
  /**
   * When the interaction's own screen was on the display, by its mark. The runner's first frame is
   * the first of any kind, often the press's (#2691), so nothing stands in for a missing mark.
   */
  readonly screenDrawnMs: number | null;
  readonly lateFrames: number | null;
}

const AB_METRICS = [
  ["frameUiMs", "UI thread frame work"],
  ["frameRenderMs", "RenderThread frame work"],
  ["maxFrameMs", "Longest frame's work"],
  ["jsMs", "JS thread CPU"],
  ["uiMs", "UI thread CPU"],
  ["renderMs", "RenderThread CPU"],
  ["processMs", "Process CPU"],
  ["screenDrawnMs", "Tap to the new screen drawn"],
  ["firstContentMs", "Tap to first content"],
  ["lateFrames", "Late frames"],
] as const satisfies readonly (readonly [keyof AbSample, string])[];

export type AbMetric = (typeof AB_METRICS)[number][0];

/** First content's name when an arm marks none and both arms go by the first frame. */
const UNMARKED_CONTENT = "Tap to first frame (an arm marks no content)";

type MarkTime = "contentMs" | "drawMs";

/** From the input to [time] of a step's settled interaction mark (a long press counts from its hold). */
const markedTime = (
  step: StepRecord & { interactionMarks?: readonly string[] },
  time: MarkTime,
): number | null => {
  const times = (step.interactionMarks ?? []).flatMap((raw) => {
    try {
      const mark = JSON.parse(raw) as { outcome?: string; inputMs?: number } & {
        [key in MarkTime]?: number;
      };
      return mark.outcome === "settled" &&
        Number.isFinite(mark.inputMs) &&
        Number.isFinite(mark[time])
        ? [(mark[time] as number) - (mark.inputMs as number)]
        : [];
    } catch {
      return [];
    }
  });
  return times.length === 1 ? Math.round((times[0] as number) * 100) / 100 : null;
};

export const sampleOf = (step: StepRecord): AbSample => ({
  frameUiMs: step.frameWork?.uiMs ?? null,
  frameRenderMs: step.frameWork?.renderMs ?? null,
  maxFrameMs: step.frameWork?.maxFrameMs ?? null,
  uiMs: step.threadWork?.uiMs ?? null,
  renderMs: step.threadWork?.renderMs ?? null,
  jsMs: step.threadWork?.jsMs ?? null,
  processMs: step.threadWork?.processMs ?? null,
  firstContentMs: markedTime(step, "contentMs") ?? step.responseMs ?? step.firstFrameMs,
  unmarkedContentMs: step.responseMs ?? step.firstFrameMs,
  contentMarked: markedTime(step, "contentMs") !== null,
  screenDrawnMs: markedTime(step, "drawMs"),
  lateFrames: step.frames.deadlineMissed,
});

export interface Spread {
  readonly n: number;
  readonly median: number;
  /** The middle half: the 25th to the 75th percentile. */
  readonly p25: number;
  readonly p75: number;
  readonly min: number;
  readonly max: number;
}

const quantile = (sorted: readonly number[], q: number): number => {
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return (
    (sorted[low] as number) + ((sorted[high] as number) - (sorted[low] as number)) * (at - low)
  );
};

const round = (value: number): number => Math.round(value * 10) / 10;

export const spread = (values: readonly number[]): Spread | null => {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  return {
    n: sorted.length,
    median: round(quantile(sorted, 0.5)),
    p25: round(quantile(sorted, 0.25)),
    p75: round(quantile(sorted, 0.75)),
    min: round(sorted[0] as number),
    max: round(sorted[sorted.length - 1] as number),
  };
};

/** The standard normal's cumulative distribution (Abramowitz and Stegun 7.1.26). */
const normalCdf = (z: number): number => {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
};

/**
 * The Mann-Whitney U test of [a] against [b]: the two-sided p-value, by the normal approximation
 * with the tie correction and a continuity correction. It assumes nothing of the distributions,
 * which a stall's long tail would break for a t-test.
 */
export const mannWhitney = (a: readonly number[], b: readonly number[]): number => {
  const n1 = a.length;
  const n2 = b.length;
  if (n1 === 0 || n2 === 0) return 1;
  const all = [...a.map((v) => ({ v, arm: 0 })), ...b.map((v) => ({ v, arm: 1 }))].toSorted(
    (x, y) => x.v - y.v,
  );
  const ranks: number[] = Array.from({ length: all.length }, () => 0);
  let ties = 0;
  for (let i = 0; i < all.length;) {
    let j = i;
    while (j + 1 < all.length && all[j + 1]?.v === all[i]?.v) j += 1;
    const t = j - i + 1;
    ties += t ** 3 - t;
    for (let k = i; k <= j; k += 1) ranks[k] = (i + j) / 2 + 1;
    i = j + 1;
  }
  const rankSumA = all.reduce(
    (sum, item, i) => sum + (item.arm === 0 ? (ranks[i] as number) : 0),
    0,
  );
  const u = rankSumA - (n1 * (n1 + 1)) / 2;
  const n = n1 + n2;
  const variance = ((n1 * n2) / 12) * (n + 1 - ties / (n * (n - 1)));
  if (variance <= 0) return 1;
  const z = (Math.abs(u - (n1 * n2) / 2) - 0.5) / Math.sqrt(variance);
  return Math.min(1, 2 * (1 - normalCdf(Math.max(0, z))));
};

export type Call = "B slower" | "B faster" | "no difference" | "too few";

/** Fewer samples a side than this and no call is made. */
const MIN_SAMPLES = 5;
/** The p-value under which a difference counts. */
const ALPHA = 0.05;

/**
 * The call on one metric: a difference counts when the test finds it (p under [ALPHA]) and it is
 * big enough to matter: at least 1 ms (or one late frame) and 5% of A's median.
 */
export const callOf = (a: Spread | null, b: Spread | null, p: number): Call => {
  if (a === null || b === null || a.n < MIN_SAMPLES || b.n < MIN_SAMPLES) return "too few";
  const delta = b.median - a.median;
  const matters = Math.abs(delta) >= Math.max(1, 0.05 * Math.abs(a.median));
  if (p >= ALPHA || !matters) return "no difference";
  return delta > 0 ? "B slower" : "B faster";
};

export interface MetricRow {
  readonly metric: AbMetric;
  /** First content only: false when an arm marks none, so both went by the first frame. */
  readonly marked?: boolean;
  readonly a: Spread | null;
  readonly b: Spread | null;
  readonly deltaMs: number | null;
  /** B − A as a percentage of A's median, to one decimal; null when A's median is 0. */
  readonly deltaPercent: number | null;
  readonly p: number | null;
  readonly call: Call;
}

export interface InteractionRow {
  /** `<scenario>/<measure>`, as the runner names a step. */
  readonly interaction: string;
  readonly metrics: readonly MetricRow[];
}

/** One measured step of an arm, with whether its round ran on a busy PC. */
export interface ArmStep {
  readonly step: StepRecord;
  readonly busy: boolean;
}

/**
 * Whether a step's touch came on a Wave that never went idle: its work then holds whatever kept
 * Wave busy (Normalize Volume's loudness meter, #2258), on either build, so it can't be compared.
 */
const notIdle = (step: StepRecord): boolean => step.quiet?.reached === false;

/** How many of [steps] were played on a Wave that never went idle. */
export const notIdleSteps = (steps: readonly ArmStep[]): { notIdle: number; of: number } => ({
  notIdle: steps.filter((s) => notIdle(s.step)).length,
  of: steps.length,
});

/**
 * The report's line on the steps left out for a busy Wave. An arm's first touch can come while
 * its launch work still runs; past half of an arm's steps, something keeps Wave busy.
 */
export const idleLine = (
  a: { notIdle: number; of: number },
  b: { notIdle: number; of: number },
): string => {
  if (a.notIdle + b.notIdle === 0) return "Idle: Wave went idle before every touch.";
  const counts =
    `Idle: Wave never went idle before ${a.notIdle} of A's ${a.of} steps and ` +
    `${b.notIdle} of B's ${b.of}, left out.`;
  return [a, b].some((arm) => arm.notIdle * 2 > arm.of)
    ? `${counts} Something kept it busy: turn Normalize Volume off in the saved data ` +
        "(Settings › Playback) and stop playback."
    : counts;
};

/**
 * Compares arm [a]'s steps with arm [b]'s, interaction by interaction. A step from a busy round
 * is left out unless [keepBusy]; a step played before Wave went idle always is.
 */
export const compareArms = (
  a: readonly ArmStep[],
  b: readonly ArmStep[],
  keepBusy = false,
): InteractionRow[] => {
  const keyOf = (step: StepRecord): string => `${step.scenario}/${step.measure}`;
  const kept = (steps: readonly ArmStep[]) =>
    steps.filter((s) => (keepBusy || !s.busy) && !notIdle(s.step));
  const keys = [...new Set([...a, ...b].map((s) => keyOf(s.step)))];
  return keys.map((interaction) => {
    const samples = (steps: readonly ArmStep[]) =>
      kept(steps)
        .filter((s) => keyOf(s.step) === interaction)
        .map((s) => sampleOf(s.step));
    const sa = samples(a);
    const sb = samples(b);
    // A build that marks no interaction has only its first frame: the other arm's mark, later on
    // the same frames, would read as a slowdown (#2258).
    const marked = [...sa, ...sb].every((s) => s.contentMarked);
    return {
      interaction,
      metrics: AB_METRICS.map(([metric]) => {
        const key = metric === "firstContentMs" && !marked ? "unmarkedContentMs" : metric;
        const values = (list: readonly AbSample[]) =>
          list.map((s) => s[key]).filter((v): v is number => v !== null);
        const va = values(sa);
        const vb = values(sb);
        const spreadA = spread(va);
        const spreadB = spread(vb);
        const p = va.length > 0 && vb.length > 0 ? mannWhitney(va, vb) : null;
        return {
          metric,
          ...(metric === "firstContentMs" ? { marked } : {}),
          a: spreadA,
          b: spreadB,
          deltaMs:
            spreadA === null || spreadB === null ? null : round(spreadB.median - spreadA.median),
          deltaPercent:
            spreadA === null || spreadB === null || spreadA.median === 0
              ? null
              : Math.round(((spreadB.median - spreadA.median) / Math.abs(spreadA.median)) * 1000) /
                10,
          p: p === null ? null : Math.round(p * 1000) / 1000,
          call: callOf(spreadA, spreadB, p ?? 1),
        };
      }),
    };
  });
};

const cell = (s: Spread | null): string =>
  s === null ? "-" : `${s.median} (${s.p25}–${s.p75}, n ${s.n})`;

const signed = (value: number): string => `${value > 0 ? "+" : ""}${value}`;

/** B − A as the percentage of A's median, whole above 10%, with the absolute change beside it. */
const change = (m: MetricRow): string => {
  if (m.deltaMs === null) return "-";
  const absolute = `${signed(m.deltaMs)}${m.metric === "lateFrames" ? "" : " ms"}`;
  if (m.deltaPercent === null) return absolute;
  const percent = Math.abs(m.deltaPercent) >= 10 ? Math.round(m.deltaPercent) : m.deltaPercent;
  return `${signed(percent)}% (${absolute})`;
};

/**
 * The comparison as a Markdown table: median (middle half, samples) per arm, the change as a
 * percentage of A's median, the Mann-Whitney p and the call.
 */
export const formatComparisonTable = (
  rows: readonly InteractionRow[],
  labels: { readonly a: string; readonly b: string },
): string => {
  const lines = [
    `| Interaction | Metric | A: ${labels.a} | B: ${labels.b} | Change | p | Call |`,
    "| --- | --- | ---: | ---: | ---: | ---: | --- |",
  ];
  for (const row of rows)
    for (const m of row.metrics) {
      if (m.a === null && m.b === null) continue;
      const name =
        m.marked === false
          ? UNMARKED_CONTENT
          : (AB_METRICS.find(([key]) => key === m.metric)?.[1] ?? m.metric);
      lines.push(
        `| ${row.interaction} | ${name}${m.metric === "lateFrames" ? " (secondary)" : ""} | ${cell(m.a)} | ${cell(m.b)} | ` +
          `${change(m)} | ${m.p ?? "-"} | ${m.call} |`,
      );
    }
  return lines.join("\n");
};
