// Pools paired weak-emulator runs per arm (#2246): several builds (arms), each measured in
// randomized rounds, one results file and one app-log window per scenario. For every action it
// reports nearest-rank p50/p90/p99 and worst over the intended attempts (a missing one ranks as
// infinity, never dropped), the missed frame deadline rate, JS blocks over 50 ms and peak PSS,
// and checks each against the #2209 contract. Percentiles are pooled ranks, never averages.
//   node scripts/perf/perf.ts arms <manifest.json> [--json <out>]
import { JS_BLOCK_MS } from "../../packages/core/src/index.ts";
import { FRAME_PARTS } from "./device.ts";
import { blockCount, checkLog } from "./emulatorCheck.ts";
import { resolveAttempts, windowFromSteps } from "./interactionRuns.ts";
import type { Results, MeasuredStep } from "./results.ts";
import { findScenario } from "./scenarios.ts";

type FramePart = (typeof FRAME_PARTS)[number];

/** One scenario's results file and its app-log window, from one arm in one round. */
export interface ArmRun {
  readonly arm: string;
  readonly round: number;
  readonly fixture: string;
  readonly condition: string;
  readonly scenario: string;
  /** The results file (JSON Lines), relative to the manifest. */
  readonly results: string;
  /** The app log (`files/logs/wave.log`) read after the scenario, relative to the manifest. */
  readonly log?: string;
  /** The device's clock when the scenario began: log entries from then on are its own. */
  readonly since?: string;
  /** Unrecorded iterations whose long-press lines come first in the log window. */
  readonly warmupHolds?: number;
}

export interface Manifest {
  /** The device label `emulator.ts` printed. */
  readonly device: string;
  /** Arms in the order the report lists them; the first is the baseline the deltas count from. */
  readonly arms: readonly string[];
  readonly runs: readonly ArmRun[];
  /** The display's refresh rate, for runs whose record lacks it (before #2246's fallback). */
  readonly hz?: number;
}

/** The #2209 contract (docs/performance/2210-interactions.md, spec #2245). */
const CONTRACT = {
  /** Warm presentation p90 within two display frames. */
  p90Frames: 2,
  p99Ms: 50,
  missRate: 0.01,
  pssMb: 500,
} as const;

/** The timing kind a scenario's measured step stamps (`InteractionStamp.kind`), when it has one. */
export const KIND_OF: Readonly<Record<string, string>> = {
  "tab-first/first": "tab",
  "tab-switch/tab": "tab",
  "rapid-tabs/burst": "tab",
  "push-library/push": "push",
  "push-library/pop": "pop",
  "push-settings/push": "push",
  "push-settings/pop": "pop",
  "push-tracklist/push": "push",
  "push-tracklist/pop": "pop",
  "push-playlist/push": "push",
  "push-playlist/pop": "pop",
  "push-release-playlist/push": "push",
  "push-release-playlist/pop": "pop",
  "now-playing/open": "nowPlayingOpen",
  "now-playing/close": "nowPlayingClose",
  "now-playing-first/open": "nowPlayingOpen",
  "now-playing-return/open": "nowPlayingOpen",
  "now-playing-return/close": "nowPlayingClose",
  "now-playing-skipped/open": "nowPlayingOpen",
  "now-playing-skipped/close": "nowPlayingClose",
  "now-playing-immediate/open": "nowPlayingOpen",
  "now-playing-immediate/close": "nowPlayingClose",
  "queue/open": "queue",
  "queue-first/open": "queue",
  "queue-swipe/open": "queue",
  "related-drag/open": "relatedOpen",
  "related-drag/close": "relatedClose",
  "hold-home-card/menu": "longPressMenu",
  "hold-library-row/menu": "longPressMenu",
  "hold-playlist/menu": "longPressMenu",
  "hold-song/menu": "longPressMenu",
};

/** Proxies between the available marks. Touch-down precedes the deliberate long-press delay. */
export const handlerPhases = (
  step: Pick<MeasuredStep, "scenario" | "inputToJsMs" | "fromMarkAt" | "responseMs">,
) => {
  const { inputToJsMs, responseMs } = step;
  const input =
    !step.scenario.startsWith("hold-") && finite(inputToJsMs) && inputToJsMs >= 0
      ? inputToJsMs
      : null;
  const handler = input ?? (finite(step.fromMarkAt) ? 0 : null);
  const processing =
    handler !== null && finite(responseMs) && responseMs >= handler ? responseMs - handler : null;
  return { input, processing };
};

/** A long-press menu's line in the app log (Core's `longPressMenuLine`). */
export interface MenuLine {
  readonly at: string;
  readonly from: string;
  readonly delayMs: number;
  /** From the delay elapsing to the menu's first frame on screen (native side when it answered). */
  readonly firstFrameMs: number;
  /** From the delay elapsing to JS's first frame with the menu; unset in lines without it. */
  readonly jsFirstFrameMs?: number;
  /** The background work the line says ran meanwhile ("none", "scan"…). */
  readonly meanwhile?: string;
}

const ENTRY = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) [A-Z] ([^:]+): (.*)$/;
const DURATION = String.raw`(\d+(?:\.\d+)?) (ms|s)`;
const MENU = new RegExp(
  String.raw`^(?:Slow )?[Ll]ong-press menu on (.+?): delay ${DURATION}, then first frame ${DURATION} after it(?: on screen \(JS ${DURATION}\))?`,
);
const MEANWHILE = /meanwhile: ([^;]+)/;
const toMs = (value: string, unit: string): number =>
  unit === "s" ? Math.round(Number(value) * 1000) : Number(value);

/** The long-press menus the log holds from [since] up to [until] (exclusive), in order. */
export const menuLines = (text: string, since = "", until = "￿"): MenuLine[] =>
  text.split(/\r?\n/).flatMap((raw) => {
    const entry = ENTRY.exec(raw);
    if (entry === null || entry[1]! < since || entry[1]! >= until) return [];
    const menu = MENU.exec(entry[3]!);
    if (menu === null) return [];
    const meanwhile = MEANWHILE.exec(entry[3]!)?.[1];
    return [
      {
        at: entry[1]!,
        from: menu[1]!,
        delayMs: toMs(menu[2]!, menu[3]!),
        firstFrameMs: toMs(menu[4]!, menu[5]!),
        ...(menu[6] === undefined ? {} : { jsFirstFrameMs: toMs(menu[6], menu[7]!) }),
        ...(meanwhile === undefined ? {} : { meanwhile }),
      },
    ];
  });

/** Nearest rank over [eligible] attempts; the unmeasured ones rank above every value (null). */
export const nearestRank = (
  values: readonly number[],
  eligible: number,
  percent: number,
): number | null => {
  if (eligible <= 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.ceil((eligible * percent) / 100) - 1] ?? null;
};

export interface Ranks {
  readonly intended: number;
  readonly measured: number;
  readonly coverage: number;
  readonly p50Ms: number | null;
  readonly p90Ms: number | null;
  readonly p99Ms: number | null;
  readonly worstMs: number | null;
  /** The fastest measured attempt: with the worst, the range. */
  readonly bestMs: number | null;
}

export const ranks = (values: readonly number[], intended: number): Ranks => ({
  intended,
  measured: values.length,
  coverage: intended === 0 ? 0 : values.length / intended,
  p50Ms: nearestRank(values, intended, 50),
  p90Ms: nearestRank(values, intended, 90),
  p99Ms: nearestRank(values, intended, 99),
  worstMs: nearestRank(values, intended, 100),
  bestMs: values.length === 0 ? null : Math.min(...values),
});

/** One action of one arm, pooled over its rounds. */
export interface ArmRow {
  readonly arm: string;
  readonly fixture: string;
  readonly condition: string;
  /** `<scenario>/<measure>`. */
  readonly action: string;
  readonly rounds: number;
  /** Touch to the step's expected mark (route shown, menu…): the runner's `responseMs`. */
  readonly response: Ranks;
  /** Touch to the first frame that completed after it: the runner's `firstFrameMs`. */
  readonly firstFrame: Ranks;
  /**
   * Input to the first frame of usable content, verified against Android's frame timeline
   * (interaction marks, builds that stamp them); null when no step carried marks.
   */
  readonly presented: Ranks | null;
  /** One contiguous interval split at Activity dispatch and actionable content, for exact taps only. */
  readonly verifiedTap: { inputDelay: Ranks; processing: Ranks; presentation: Ranks } | null;
  /** React commit of all cached answers in the 1,000-row dated seed. */
  readonly releaseCommit: Ranks | null;
  /** Long presses: the app log's first frame on screen after the hold delay; null for other actions. */
  readonly menu: Ranks | null;
  /** Long presses: the hold delay to JS's first frame with the menu (the line's "JS" time). */
  readonly menuJs: Ranks | null;
  /** `am start -W` total time, for a launch. */
  readonly launch: Ranks | null;
  /** A cold launch: the process start to Home's first content (`startup.contentAt`). */
  readonly homeContent: Ranks | null;
  /** Which of the above every arm is compared on (`SOURCES`); null when none was measured. */
  readonly source: Source | null;
  /** That latency's p50 within each round, in round order: the run-to-run spread. */
  readonly roundP50s: readonly (number | null)[];
  /**
   * Where the time went. Input delay: the touch to JS's handler (`inputToJsMs`). Processing: the
   * handler to the step's response mark. Presentation: the content ready to its verified frame
   * on screen (interaction marks; null for builds without them).
   */
  readonly phases: {
    readonly inputDelay: Ranks;
    readonly processing: Ranks;
    readonly presentation: Ranks | null;
  };
  /**
   * Android's frame parts (gfxinfo framestats), the slowest frame of each attempt: UI thread
   * input/animation/measure/layout (`traversalMs`), UI thread draw recording (`drawMs`),
   * RenderThread sync and issue, GPU.
   */
  readonly parts: Readonly<Record<FramePart, Ranks>>;
  readonly frames: number;
  readonly late: number;
  readonly missRate: number | null;
  /** JS blocks over 50 ms in the log windows of the scenarios this action ran in. */
  readonly jsBlocks: number;
  readonly longestJsBlockMs: number | null;
  readonly peakPssMb: number | null;
  readonly errors: readonly string[];
}

export interface LoadedRun extends ArmRun {
  readonly data: Results;
  readonly logText: string;
}

const finite = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** The JS blocks over 50 ms the run's log window holds. */
const blocksOf = (run: LoadedRun) =>
  run.logText === "" || run.since === undefined
    ? []
    : checkLog(run.logText, { since: run.since, noiseMs: 0 }).blocks.filter(
        (block) => block.durationMs > JS_BLOCK_MS,
      );

interface ActionRun {
  readonly run: LoadedRun;
  readonly steps: MeasuredStep[];
  readonly intended: number;
}

/** A runner can skip a whole scenario or abandon it halfway through an iteration. Recover the
 * single-scenario plan from its header so these missing steps cannot improve the percentiles. */
const plannedSteps = (run: LoadedRun): Map<string, number> => {
  const counts = new Map<string, number>();
  const runner = run.data.run?.runner;
  const scenario = findScenario(run.scenario);
  if (
    !scenario ||
    !runner ||
    !Array.isArray(runner.scenarios) ||
    runner.scenarios.length !== 1 ||
    runner.scenarios[0] !== run.scenario ||
    !Array.isArray(runner.tabs) ||
    runner.tabs.length < 2
  )
    return counts;
  const iterations =
    typeof runner.iterations === "number" ? runner.iterations : scenario.iterations;
  const variants = Array.isArray(runner.variants) ? runner.variants.length : 1;
  for (const step of scenario.steps({
    tabs: runner.tabs,
    artist: typeof runner.artist === "string" ? runner.artist : null,
    playlist: typeof runner.playlist === "string" ? runner.playlist : null,
  })) {
    const action = `${scenario.name}/${step.measure}`;
    counts.set(action, (counts.get(action) ?? 0) + iterations * variants);
  }
  return counts;
};

/** Every arm's rows, keyed by fixture, condition and action, in the manifest's arm order. */
/** [rows] by fixture, condition and [what] (an action or a scan), then in the manifest's arm order. */
const inReportOrder = <
  Row extends { readonly fixture: string; readonly condition: string; readonly arm: string },
>(
  rows: readonly Row[],
  manifest: Manifest,
  what: (row: Row) => string,
): Row[] => {
  const order = new Map(manifest.arms.map((arm, i) => [arm, i]));
  return rows.toSorted(
    (a, b) =>
      a.fixture.localeCompare(b.fixture) ||
      a.condition.localeCompare(b.condition) ||
      what(a).localeCompare(what(b)) ||
      (order.get(a.arm) ?? 99) - (order.get(b.arm) ?? 99),
  );
};

export const armRows = (manifest: Manifest, runs: readonly LoadedRun[]): ArmRow[] => {
  const groups = new Map<string, ActionRun[]>();
  for (const run of runs) {
    const measures = new Map<string, MeasuredStep[]>();
    const plan = plannedSteps(run);
    for (const action of plan.keys()) measures.set(action, []);
    for (const step of run.data.steps) {
      const action = `${step.scenario}/${step.measure}`;
      measures.set(action, [...(measures.get(action) ?? []), step]);
    }
    for (const [action, steps] of measures) {
      const key = JSON.stringify([run.fixture, run.condition, action, run.arm]);
      const intended = Math.max(steps.length, plan.get(action) ?? 0);
      groups.set(key, [...(groups.get(key) ?? []), { run, steps, intended }]);
    }
  }
  const rows: ArmRow[] = [];
  for (const [key, parts] of groups) {
    const [fixture, condition, action, arm] = JSON.parse(key) as string[];
    const steps = parts.flatMap((part) => part.steps);
    const sets = latencies(action!, parts);
    const source = SOURCES.find((name) => (sets[name]?.measured ?? 0) > 0) ?? null;
    const roundNumbers = [...new Set(parts.map((part) => part.run.round))].toSorted(
      (a, b) => a - b,
    );
    const roundP50s =
      source === null
        ? []
        : roundNumbers.map(
            (round) =>
              latencies(
                action!,
                parts.filter((part) => part.run.round === round),
              )[source]?.p50Ms ?? null,
          );
    const intended = sets.response!.intended;
    const frames = steps.reduce((sum, step) => sum + step.frames.total, 0);
    const late = steps.reduce((sum, step) => sum + step.frames.deadlineMissed, 0);
    const scenarioRuns = [...new Set(parts.map((part) => part.run))];
    const blocks = scenarioRuns.flatMap(blocksOf);
    const pss = scenarioRuns.flatMap((run) =>
      run.data.memory.flatMap((record) =>
        finite(record.totalPssKb) ? [record.totalPssKb / 1024] : [],
      ),
    );
    const handlers = steps.map(handlerPhases);
    rows.push({
      arm: arm!,
      fixture: fixture!,
      condition: condition!,
      action: action!,
      rounds: roundNumbers.length,
      response: sets.response!,
      firstFrame: sets.firstFrame!,
      presented: sets.presented ?? null,
      verifiedTap: verifiedTapPhases(action!, steps, intended),
      releaseCommit:
        action === "push-release-playlist/push"
          ? ranks(
              steps.map((step) => step.phasesMs?.["playlist.releaseAll"]).filter(finite),
              intended,
            )
          : null,
      menu: sets.menu ?? null,
      menuJs: sets.menuJs ?? null,
      launch: sets.launch ?? null,
      homeContent: sets.homeContent ?? null,
      source,
      roundP50s,
      phases: {
        inputDelay: ranks(handlers.map((h) => h.input).filter(finite), intended),
        processing: ranks(handlers.map((h) => h.processing).filter(finite), intended),
        presentation: sets.presentation ?? null,
      },
      parts: Object.fromEntries(
        FRAME_PARTS.map((part) => [
          part,
          ranks(
            steps.map((step) => step.frameParts?.[part]?.maxMs ?? null).filter(finite),
            intended,
          ),
        ]),
      ) as Record<FramePart, Ranks>,
      frames,
      late,
      missRate: frames === 0 ? null : late / frames,
      jsBlocks: blockCount(blocks),
      longestJsBlockMs: blocks.length === 0 ? null : Math.max(...blocks.map((b) => b.durationMs)),
      peakPssMb: pss.length === 0 ? null : Math.round(Math.max(...pss)),
      errors: scenarioRuns.flatMap((run) => run.data.errors.map((error) => error.message)),
    });
  }
  return inReportOrder(rows, manifest, (row) => row.action);
};

/**
 * The latency every arm of an action is compared on, the first an arm measured: the app log's
 * menu frame for a hold, the process start to Home's first content (`startup.contentAt`) for a
 * cold launch, else `am start -W`, else the runner's response. Each exists in
 * every perf build back to 1.70.0, so arms compare like for like; the verified presentation
 * (interaction marks, newer builds only) is reported beside it, never in its place.
 */
const SOURCES = ["menu", "homeContent", "launch", "response"] as const;
type Source = (typeof SOURCES)[number];

/** Each latency source's ranks over [parts]' steps, the intended attempts. */
const latencies = (
  action: string,
  parts: readonly ActionRun[],
): Partial<Record<Source | "firstFrame" | "presented" | "presentation" | "menuJs", Ranks>> => {
  const steps = parts.flatMap((part) => part.steps);
  const intended = parts.reduce((total, part) => total + part.intended, 0);
  const kind = KIND_OF[action];
  const out: Partial<
    Record<Source | "firstFrame" | "presented" | "presentation" | "menuJs", Ranks>
  > = {
    response: ranks(steps.map((step) => step.responseMs).filter(finite), intended),
    firstFrame: ranks(steps.map((step) => step.firstFrameMs).filter(finite), intended),
  };
  if (kind !== undefined && steps.some((step) => (step.interactionMarks ?? []).length > 0)) {
    const times: number[] = [];
    const presentation: number[] = [];
    for (const { run, steps: own } of parts) {
      const window = windowFromSteps(`${run.arm}#${run.round}`, kind, own);
      for (const attempt of resolveAttempts(window))
        if (attempt.outcome === "presented" && attempt.clock === "native") {
          times.push(attempt.presentedMs - attempt.inputMs);
          presentation.push(attempt.presentedMs - attempt.readyMs);
        }
    }
    out.presented = ranks(times, intended);
    out.presentation = ranks(presentation, intended);
  }
  if (kind === "longPressMenu") {
    const lines = parts.flatMap(({ run, steps: own }) =>
      menuLines(run.logText, run.since ?? "")
        .slice(run.warmupHolds ?? 0)
        .slice(0, own.length),
    );
    out.menu = ranks(
      lines.map((line) => line.firstFrameMs),
      intended,
    );
    out.menuJs = ranks(lines.map((line) => line.jsFirstFrameMs).filter(finite), intended);
  }
  const launches = steps.flatMap((step) =>
    step.launch === undefined ? [] : [step.launch.totalTimeMs ?? null],
  );
  if (launches.length > 0) {
    out.launch = ranks(launches.filter(finite), intended);
  }
  if (action === "startup/cold") {
    out.homeContent = ranks(
      steps.flatMap((step) => {
        const at = step.appStartup?.["startup.contentAt"];
        const start = step.appStartup?.["startup.startTime"];
        return step.launch !== undefined && finite(at) && finite(start) ? [at - start] : [];
      }),
      intended,
    );
  }
  return out;
};

function verifiedTapPhases(action: string, steps: MeasuredStep[], intended: number) {
  const kind = KIND_OF[action];
  if (!kind || !steps.some((step) => step.singleTap)) return null;
  const attempts = resolveAttempts(windowFromSteps("tap", kind, steps));
  const values = attempts.flatMap((attempt, index) => {
    const step = steps[index]!;
    const lift = step.nativeLift;
    if (
      attempt.outcome !== "presented" ||
      attempt.clock !== "native" ||
      !step.singleTap ||
      !lift ||
      lift.downMs !== step.touchAt ||
      lift.liftMs !== attempt.inputMs ||
      !(
        lift.liftMs <= lift.handlerMs &&
        lift.handlerMs <= attempt.readyMs &&
        attempt.readyMs <= attempt.presentedMs
      )
    )
      return [];
    return [
      {
        input: lift.handlerMs - lift.liftMs,
        processing: attempt.readyMs - lift.handlerMs,
        presentation: attempt.presentedMs - attempt.readyMs,
      },
    ];
  });
  return {
    inputDelay: ranks(
      values.map((v) => v.input),
      intended,
    ),
    processing: ranks(
      values.map((v) => v.processing),
      intended,
    ),
    presentation: ranks(
      values.map((v) => v.presentation),
      intended,
    ),
  };
}

/** The latency a row is judged and compared on (`SOURCES`). */
export const headline = (row: ArmRow): { source: string; ranks: Ranks } | null => {
  if (row.source === null) return null;
  const judged = row[row.source];
  return judged === null ? null : { source: row.source, ranks: judged };
};

export interface Verdict {
  readonly p90: boolean | null;
  readonly p99: boolean | null;
  readonly missRate: boolean | null;
  readonly pss: boolean | null;
}

/** The row against the #2209 contract at [hz]; null where the row has no such number. */
export const contractVerdict = (row: ArmRow, hz: number): Verdict => {
  const judged = headline(row);
  const p90 = judged?.ranks.p90Ms ?? null;
  const p99 = judged?.ranks.p99Ms ?? null;
  const measuredAny = judged !== null && judged.ranks.measured > 0;
  return {
    p90: measuredAny ? p90 !== null && p90 <= (CONTRACT.p90Frames * 1000) / hz : null,
    p99: measuredAny ? p99 !== null && p99 <= CONTRACT.p99Ms : null,
    missRate: row.missRate === null ? null : row.missRate < CONTRACT.missRate,
    pss: row.peakPssMb === null ? null : row.peakPssMb < CONTRACT.pssMb,
  };
};

const ms = (value: number | null): string => (value === null ? "∞" : `${Math.round(value)}`);
const mark = (ok: boolean | null): string => (ok === null ? "–" : ok ? "pass" : "FAIL");

/** One markdown table per fixture and condition: an arm per row within each action. */
export const formatArmRows = (rows: readonly ArmRow[], hz: number): string => {
  const sections = new Map<string, ArmRow[]>();
  for (const row of rows) {
    const key = `${row.fixture}, ${row.condition}`;
    sections.set(key, [...(sections.get(key) ?? []), row]);
  }
  const out: string[] = [];
  for (const [title, own] of sections) {
    out.push(`### ${title}`, "");
    out.push(
      "| Action | Arm | Source | n | Coverage | p50 | Range | p90 | p99 | Round p50s | Missed deadlines | JS blocks > 50 ms | Peak PSS | p90 ≤ 2 frames | p99 ≤ 50 ms | < 1% missed |",
      "| --- | --- | --- | --: | --: | --: | --: | --: | --: | --- | --: | --: | --: | --- | --- | --- |",
    );
    for (const row of own) {
      const judged = headline(row);
      const r = judged?.ranks;
      const verdict = contractVerdict(row, hz);
      out.push(
        [
          row.action,
          row.arm,
          judged?.source ?? "none",
          row.response.intended,
          r === undefined ? "0%" : `${Math.round(r.coverage * 100)}%`,
          r ? ms(r.p50Ms) : "–",
          r && r.bestMs !== null ? `${ms(r.bestMs)}–${ms(r.worstMs)}` : "–",
          r ? ms(r.p90Ms) : "–",
          r ? ms(r.p99Ms) : "–",
          row.roundP50s.map(ms).join(", ") || "–",
          row.missRate === null ? "–" : `${(row.missRate * 100).toFixed(1)}% of ${row.frames}`,
          `${row.jsBlocks}${row.longestJsBlockMs === null ? "" : ` (≤ ${row.longestJsBlockMs} ms)`}`,
          row.peakPssMb === null ? "–" : `${row.peakPssMb} MB`,
          mark(verdict.p90),
          mark(verdict.p99),
          mark(verdict.missRate),
        ]
          .join(" | ")
          .replace(/^/, "| ")
          .concat(" |"),
      );
    }
    out.push("");
  }
  return out.join("\n");
};

/** Where each action's time went, per arm: the phase split's and the frame parts' p50 / p90. */
export const formatArmPhases = (rows: readonly ArmRow[]): string => {
  const verified = (r: Ranks | null): string =>
    r === null ? "–" : `${r.measured}/${r.intended} (${(r.coverage * 100).toFixed(1)}%)`;
  const pair = (r: Ranks | null): string =>
    r === null || r.measured === 0 ? "–" : `${ms(r.p50Ms)} / ${ms(r.p90Ms)}`;
  const out = [
    "| Action | Arm | Input delay | Processing | Presentation | Verified presented | Verified coverage | Menu JS frame | Menu on screen | UI traversal | UI draw | RenderThread sync | RenderThread issue | GPU |",
    "| --- | --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |",
  ];
  for (const row of rows)
    out.push(
      `| ${row.action} | ${row.arm} | ${pair(row.phases.inputDelay)} | ${pair(row.phases.processing)} | ${pair(
        row.phases.presentation,
      )} | ${pair(row.presented)} | ${verified(row.presented)} | ${pair(row.menuJs)} | ${pair(row.menu)} | ${pair(row.parts.traversalMs)} | ${pair(row.parts.drawMs)} | ${pair(
        row.parts.syncMs,
      )} | ${pair(row.parts.issueMs)} | ${pair(row.parts.gpuMs)} |`,
    );
  const taps = rows.filter((row) => row.verifiedTap || row.releaseCommit);
  if (taps.length) {
    out.push(
      "",
      "Exact taps, p50 / p90 ms. The dated commit is a separate JS phase from touch down.",
      "",
      "| Fixture | Load | Action | Arm | Lift to Activity | Activity to content | Content to display | Exact taps | Dated commit | Dated coverage |",
      "| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    );
    for (const row of taps) {
      const tap = row.verifiedTap;
      out.push(
        `| ${row.fixture} | ${row.condition} | ${row.action} | ${row.arm} | ${pair(tap?.inputDelay ?? null)} | ${pair(tap?.processing ?? null)} | ${pair(tap?.presentation ?? null)} | ${verified(tap?.presentation ?? null)} | ${pair(row.releaseCommit)} | ${verified(row.releaseCommit)} |`,
      );
    }
  }
  return out.join("\n");
};

/** A scan's end in the app log (Core's `scanTimingsLogLine`). */
export interface ScanLine {
  readonly at: string;
  readonly kind: string;
  readonly found: number;
  readonly read: number;
  readonly saved: number;
  /** The scan's start to its end. */
  readonly ms: number;
  /** Of that, the saves and the Library changes: the rest is reading, reconciling and waiting. */
  readonly savingMs: number;
  readonly announcingMs: number;
}

const SCAN =
  /^Scan done \(([^)]+)\): (\d+) found, (\d+) read, (\d+) saved in \d+ batches, (\d+(?:\.\d+)?) s; saves (\d+(?:\.\d+)?) s .*?Library changes (\d+(?:\.\d+)?) s/;

/** The scans the log ended from [since] up to [until] (exclusive), in order. */
export const scanLines = (text: string, since = "", until = "￿"): ScanLine[] =>
  text.split(/\r?\n/).flatMap((raw) => {
    const entry = ENTRY.exec(raw);
    if (entry === null || entry[1]! < since || entry[1]! >= until) return [];
    const scan = SCAN.exec(entry[3]!);
    if (scan === null) return [];
    return [
      {
        at: entry[1]!,
        kind: scan[1]!,
        found: Number(scan[2]),
        read: Number(scan[3]),
        saved: Number(scan[4]),
        ms: toMs(scan[5]!, "s"),
        savingMs: toMs(scan[6]!, "s"),
        announcingMs: toMs(scan[7]!, "s"),
      },
    ];
  });

/** One arm's scans in one fixture and condition: a scan that read files apart from a no-op one. */
export interface ScanRow {
  readonly arm: string;
  readonly fixture: string;
  readonly condition: string;
  /** `<kind>, read files` or `<kind>, nothing read`. */
  readonly scan: string;
  readonly files: number;
  readonly duration: Ranks;
  readonly saving: Ranks;
  readonly roundP50s: readonly (number | null)[];
}

/** Every arm's scans over its runs' log windows, in the manifest's arm order. */
export const armScans = (manifest: Manifest, runs: readonly LoadedRun[]): ScanRow[] => {
  const groups = new Map<string, { round: number; line: ScanLine }[]>();
  for (const run of runs)
    for (const line of scanLines(run.logText, run.since ?? "")) {
      const scan = `${line.kind}, ${line.read > 0 ? "read files" : "nothing read"}`;
      const key = JSON.stringify([run.fixture, run.condition, scan, run.arm]);
      groups.set(key, [...(groups.get(key) ?? []), { round: run.round, line }]);
    }
  const rows = [...groups].map(([key, scans]): ScanRow => {
    const [fixture, condition, scan, arm] = JSON.parse(key) as string[];
    const rounds = [...new Set(scans.map((s) => s.round))].toSorted((a, b) => a - b);
    const durations = (list: typeof scans) => list.map((s) => s.line.ms);
    return {
      arm: arm!,
      fixture: fixture!,
      condition: condition!,
      scan: scan!,
      files: Math.max(...scans.map((s) => s.line.read)),
      duration: ranks(durations(scans), scans.length),
      saving: ranks(
        scans.map((s) => s.line.savingMs),
        scans.length,
      ),
      roundP50s: rounds.map((round) => {
        const own = durations(scans.filter((s) => s.round === round));
        return nearestRank(own, own.length, 50);
      }),
    };
  });
  return inReportOrder(rows, manifest, (row) => row.scan);
};

/** The scans' duration per arm: n, p50, range, p90 and each round's p50, with the saves' p50. */
export const formatArmScans = (rows: readonly ScanRow[]): string => {
  const out = [
    "| Fixture, condition | Scan | Arm | n | Files read (max) | p50 s | Range s | p90 s | Round p50s s | Saves p50 s |",
    "| --- | --- | --- | --: | --: | --: | --: | --: | --- | --: |",
  ];
  const s = (value: number | null): string => (value === null ? "∞" : (value / 1000).toFixed(1));
  for (const row of rows)
    out.push(
      `| ${row.fixture}, ${row.condition} | ${row.scan} | ${row.arm} | ${row.duration.measured} | ${row.files} | ${s(
        row.duration.p50Ms,
      )} | ${s(row.duration.bestMs)}–${s(row.duration.worstMs)} | ${s(row.duration.p90Ms)} | ${row.roundP50s
        .map(s)
        .join(", ")} | ${s(row.saving.p50Ms)} |`,
    );
  return out.join("\n");
};
