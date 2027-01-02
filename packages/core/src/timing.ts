/** Every build's navigation timing rules and app-log text. No platform work lives here. */
import { COUNTED_KIND_NAMES, type InteractionCount } from "./interactions.ts";

/**
 * Budgets count from the finger's lift (the owner's decision, #1599): a tap held 120 ms is shown as
 * held, not charged. A step with no lift heard counts from its touch, one with no touch from its
 * press (`timingSplit`). A long-press menu counts from its delay elapsing.
 */
export const TIMING_BUDGETS = {
  tab: { responseMs: 100, firstFrameMs: 50 },
  push: { responseMs: 100, firstFrameMs: 50 },
  pop: { responseMs: 100, firstFrameMs: 50 },
  nowPlayingOpen: { responseMs: 50, firstFrameMs: 50 },
  nowPlayingClose: { responseMs: 50, firstFrameMs: 50 },
  queue: { responseMs: 100, firstFrameMs: 50 },
  relatedOpen: { firstFrameMs: 50 },
  relatedClose: { firstFrameMs: 50 },
  artistLink: { firstFrameMs: 200 },
  albumLink: { firstFrameMs: 200 },
  goToArtist: { firstFrameMs: 200 },
  choiceCard: { responseMs: 100 },
  /** Counted from the hold delay elapsing, not from the finger: the delay is the user's setting. */
  longPressMenu: { firstFrameMs: 100 },
  screen: { firstFrameMs: 50, contentMs: 400 },
  readMs: 16,
  lateFrameFactor: 1.5,
  hitchMs: 500,
  freezeMs: 3000,
  summaryIntervalMs: 5 * 60_000,
} as const;

export type TimingKind =
  | "tab"
  | "push"
  | "pop"
  | "nowPlayingOpen"
  | "nowPlayingClose"
  | "queue"
  | "relatedOpen"
  | "relatedClose"
  | "artistLink"
  | "albumLink"
  | "goToArtist"
  | "choiceCard"
  | "longPressMenu";

/**
 * A render span over this, in a navigation's window, is named in its line (#1569): every one, not
 * only the one a JS block puts down to it.
 */
export const SLOW_RENDER_MS = 30;

/** A screen or section's render span in a navigation's window (`useRenderCost` in the app). */
export interface TimingRender {
  readonly name: string;
  /** Total render plus commit span, retained for older callers and thresholding. */
  readonly durationMs: number;
  /** Component-tree render time when the caller can mark its end. */
  readonly renderMs?: number;
  /** Commit work after the component-tree render ended. */
  readonly commitMs?: number;
  /** Props that changed and caused a hidden tab to render. */
  readonly cause?: string;
  /** When it began, after the step's zero (the lift, #1600). */
  readonly offsetMs: number;
}

/**
 * Known milestones of a gesture; a superseded gesture can have only its response. The first frame
 * is the one Android drew on screen when its frame timing saw it, and then [jsFirstFrameMs] holds
 * JS's `requestAnimationFrame` after the commit as a second number (#1569). Without it the first
 * frame is JS's. Budgets judge `firstFrameMs`.
 */
export interface TimingMeasurements {
  readonly kind: TimingKind;
  readonly responseMs?: number;
  readonly firstFrameMs?: number;
  readonly jsFirstFrameMs?: number;
  /** The screen it began on, as `InteractionCount`'s. */
  readonly screen?: string;
}

/** What a step's milestones count from: the lift, else its touch, else its press (`timingSplit`). */
export type TimingZero = "lift" | "touch" | "press";

/** A press's moments, on one clock (performance.now() in the app). */
export interface TimingPress {
  /** The finger down (the touch's native timestamp); the press itself when no touch made it. */
  readonly downAt: number;
  /** The finger's lift (the touch end's native timestamp), when JS heard it. */
  readonly liftAt?: number;
  /** When the handler began the step (`onPress` ran). */
  readonly pressAt: number;
  /** When the step's navigation action was dispatched (or Now Playing's spring started). */
  readonly dispatchAt?: number;
}

/** A press split into its parts (#1600). Each part is left out when it wasn't heard. */
export interface TimingSplit {
  /** What the step's milestones and budgets count from. */
  readonly zeroAt: number;
  readonly zero: TimingZero;
  /** From the finger down to its lift. */
  readonly heldMs?: number;
  /** From the lift to the handler running: JS busy with something else. */
  readonly waitedMs?: number;
  /** From the zero to the dispatch. */
  readonly dispatchMs?: number;
}

/**
 * Where a step's clock starts (#1600). The lift when it was heard and the step began after it; a
 * step begun with the finger still down counts from its press, and keeps its hold. A lift before
 * the down, or not a finite time, wasn't this touch's. A dispatch before the press was another
 * step's.
 */
export const timingSplit = (press: TimingPress): TimingSplit => {
  const { downAt, pressAt, dispatchAt } = press;
  const liftAt =
    press.liftAt !== undefined && Number.isFinite(press.liftAt) && press.liftAt >= downAt
      ? press.liftAt
      : undefined;
  const zeroAt =
    liftAt !== undefined && liftAt <= pressAt ? liftAt : liftAt === undefined ? downAt : pressAt;
  const zero: TimingZero =
    liftAt !== undefined && zeroAt === liftAt ? "lift" : zeroAt < pressAt ? "touch" : "press";
  return {
    zeroAt,
    zero,
    ...(liftAt === undefined ? {} : { heldMs: liftAt - downAt }),
    ...(zero === "lift" ? { waitedMs: pressAt - zeroAt } : {}),
    ...(dispatchAt !== undefined && Number.isFinite(dispatchAt) && dispatchAt >= pressAt
      ? { dispatchMs: dispatchAt - zeroAt }
      : {}),
  };
};

export interface TimingTap {
  readonly kind: TimingKind;
  readonly from: string;
  readonly to: string;
  /** What its milestones count from (#1600); a sample without it counts from the finger down. */
  readonly zero?: TimingZero;
  /** From the finger down to its lift. */
  readonly heldMs?: number;
  /** From the lift to the handler running. */
  readonly waitedMs?: number;
  /** From the zero to its navigation's dispatch. */
  readonly dispatchMs?: number;
  readonly responseMs: number;
  readonly firstFrameMs: number;
  /** Set when [firstFrameMs] is the frame on screen (#1569): JS's frame after the commit. */
  readonly jsFirstFrameMs?: number;
  readonly settledMs: number;
  /**
   * From the zero to the lift of the gesture that made it, for one counted from its touch: a swipe's
   * own travel. Its line then also gives the milestones from the lift.
   */
  readonly fingerLiftMs?: number;
  readonly background?: readonly string[];
  readonly offline?: boolean;
  readonly longestJsBlockMs?: number;
  /** The render spans over `SLOW_RENDER_MS` in its window. */
  readonly renders?: readonly TimingRender[];
  /** The slow screen it opened, told in its line instead of one of its own (#3390). */
  readonly slowScreen?: TimingScreen;
  /** The frames its transition missed, told in its line too. */
  readonly missed?: LaneFrames;
}

/** A transition's late frames by thread; a lane with no answer, or none late, is unset. */
export interface LaneFrames {
  readonly JS?: TimingFrames;
  readonly UI?: TimingFrames;
}

export interface TimingScreen {
  readonly route: string;
  readonly firstFrameMs: number;
  /** Set when [firstFrameMs] is the frame on screen (#1569). */
  readonly jsFirstFrameMs?: number;
  readonly contentMs: number;
  readonly reads?: readonly { readonly operation: string; readonly durationMs: number }[];
  readonly missedFrames?: number;
}

export interface TimingWindow {
  readonly since: number;
  readonly version: string;
  readonly commit: string;
  readonly taps: readonly TimingTap[];
  /** All gestures, including those superseded before all milestones could be observed. */
  readonly measurements?: readonly TimingMeasurements[];
  readonly screens: readonly TimingScreen[];
  readonly lostTaps?: number;
  readonly hitches?: readonly number[];
  /** What was counted but not timed (#2786). Without it the line leaves out the interactions. */
  readonly interactions?: readonly InteractionCount[];
}

/** Whole milliseconds at any length, for an app log line. */
// not UI text: times for the app log
export const roundMs = (ms: number): string => `${Math.round(ms)} ms`;

/** Same units as the log's waits: whole milliseconds, then seconds with one decimal. */
export const timingDuration = (ms: number): string =>
  ms < 1000 ? `${Math.round(ms)} ms` : `${(Math.round(ms / 100) / 10).toFixed(1)} s`;

const KIND_NAMES: Readonly<Record<TimingKind, string>> = {
  tab: "tab",
  push: "push",
  pop: "pop",
  nowPlayingOpen: "Now Playing open",
  nowPlayingClose: "Now Playing close",
  queue: "Queue",
  relatedOpen: "Related open",
  relatedClose: "Related close",
  artistLink: "artist link",
  albumLink: "album link",
  goToArtist: "Go to Artist",
  choiceCard: "choice card",
  // The summary's first frame for a menu is counted after the delay, like its own line.
  longPressMenu: "long-press menu after its delay",
};

/** At the budget is on time; settling itself has no budget. */
export const timingBudgetExceeded = (tap: TimingMeasurements): boolean => {
  const budget = TIMING_BUDGETS[tap.kind];
  return (
    ("responseMs" in budget &&
      tap.responseMs !== undefined &&
      tap.responseMs > budget.responseMs) ||
    ("firstFrameMs" in budget &&
      tap.firstFrameMs !== undefined &&
      tap.firstFrameMs > budget.firstFrameMs)
  );
};

/** "627 ms on screen (JS 377 ms)" for a frame Android drew, else JS's "377 ms". */
const firstFrameText = (ms: number, jsMs: number | undefined): string =>
  jsMs === undefined
    ? timingDuration(ms)
    : `${timingDuration(ms)} on screen (JS ${timingDuration(jsMs)})`;

/** "; renders over 30 ms: index 210 ms at +8 ms, …" in start order; nothing when there were none. */
const rendersText = (renders: readonly TimingRender[] | undefined): string => {
  if (renders === undefined || renders.length === 0) return "";
  const sorted = [...renders].sort((a, b) => a.offsetMs - b.offsetMs);
  const names = sorted
    .map(
      (render) =>
        `${render.name} ${
          render.renderMs === undefined || render.commitMs === undefined
            ? timingDuration(render.durationMs)
            : `render ${timingDuration(render.renderMs)} + commit ${timingDuration(render.commitMs)}`
        } at +${timingDuration(render.offsetMs)}${render.cause === undefined ? "" : ` (${render.cause})`}`,
    )
    .join(", ");
  return `; renders over ${SLOW_RENDER_MS} ms: ${names}`;
};

/** "; from the finger's lift at +312 ms: response 9 ms, first frame 41 ms", after the older numbers. */
const fromLiftText = ({ zero, fingerLiftMs, responseMs, firstFrameMs }: TimingTap): string => {
  if (zero !== "touch" || fingerLiftMs === undefined || !(fingerLiftMs >= 0)) return "";
  const since = (ms: number) => timingDuration(Math.max(0, ms - fingerLiftMs));
  return `; from the finger's lift at +${timingDuration(fingerLiftMs)}: response ${since(responseMs)}, first frame ${since(firstFrameMs)}`;
};

export const slowTapLine = (tap: TimingTap): string | null => {
  if (!timingBudgetExceeded(tap)) return null;
  const budget = TIMING_BUDGETS[tap.kind];
  const limits = [
    "responseMs" in budget ? `${budget.responseMs} ms response` : null,
    "firstFrameMs" in budget ? `${budget.firstFrameMs} ms first frame` : null,
  ]
    .filter((value) => value !== null)
    .join(" / ");
  const zero = tap.zero === undefined ? "" : `, from the ${tap.zero}`;
  const split = [
    tap.heldMs === undefined ? null : `held ${timingDuration(tap.heldMs)}`,
    tap.waitedMs === undefined ? null : `JS waited ${timingDuration(tap.waitedMs)}`,
    tap.dispatchMs === undefined ? null : `dispatch +${timingDuration(tap.dispatchMs)}`,
  ]
    .filter((value) => value !== null)
    .map((value) => `${value}, `)
    .join("");
  const context = [
    `meanwhile: ${tap.background?.length ? tap.background.join(", ") : "none"}`,
    ...(tap.offline ? ["offline"] : []),
    `longest JS block ${timingDuration(tap.longestJsBlockMs ?? 0)}`,
  ].join("; ");
  return `Slow ${KIND_NAMES[tap.kind]} to ${tap.to} from ${tap.from}: ${split}response ${timingDuration(tap.responseMs)}, first frame ${firstFrameText(tap.firstFrameMs, tap.jsFirstFrameMs)}, settled ${timingDuration(tap.settledMs)} (budget ${limits}${zero}); ${context}${rendersText(tap.renders)}${fromLiftText(tap)}${screenText(tap.slowScreen)}${missedText(tap.missed)}`;
};

/** "; content 900 ms; reads: Songs 210 ms" for the slow screen a tap's line also tells. */
const screenText = (screen: TimingScreen | undefined): string =>
  screen === undefined
    ? ""
    : `; content ${timingDuration(screen.contentMs)}; reads: ${readsText(screen)}`;

/** "missed 5 frames (longest gap 80 ms; JS), 3 frames (longest gap 60 ms; UI)", or nothing. */
const laneText = (lanes: LaneFrames | undefined): string => {
  const parts = (["JS", "UI"] as const).flatMap((lane) => {
    const frames = lanes?.[lane];
    return frames === undefined || frames.count <= 0
      ? []
      : [
          `${frames.count} frames (longest gap ${timingDuration(frames.longestGapMs)}; ${lane})${motionText(frames)}`,
        ];
  });
  return parts.length === 0 ? "" : `missed ${parts.join(", ")}`;
};

const motionText = ({ motion }: TimingFrames): string =>
  motion === undefined
    ? ""
    : `; its motion missed ${motion.count} (longest gap ${timingDuration(motion.longestGapMs)})`;

const missedText = (lanes: LaneFrames | undefined): string => {
  const text = laneText(lanes);
  return text === "" ? "" : `; ${text}`;
};

/**
 * How long a slow tap's line waits after it settled for the runtime to report the JS blocks of its
 * window: a block it settled in is reported only after that block ends (#1446).
 */
export const TAP_BLOCKS_WAIT_MS = 500;

export interface SlowTapLines {
  /**
   * [tap] began at [from] and settled at [to] (on the long tasks' clock): its line, if it's slow,
   * waits `TAP_BLOCKS_WAIT_MS` for the blocks of [from, to] still to be reported.
   */
  readonly settled: (tap: TimingTap, from: number, to: number, id?: number) => void;
  /** Tells transition [id]'s late frames in its waiting line; false when none waits for it. */
  readonly missed: (id: number, frames: LaneFrames) => boolean;
  /** The runtime reported a long task: a waiting tap whose window it touches may name it. */
  readonly block: (startTime: number, durationMs: number) => void;
  /** Writes every waiting line now (Wave left the screen, before its speed summary). */
  readonly flush: () => void;
}

/** Slow taps' lines, each written once the JS blocks of its window have been reported. */
export const createSlowTapLines = (ports: {
  readonly write: (line: string) => void;
  readonly later: (ms: number, run: () => void) => void;
}): SlowTapLines => {
  const waiting: {
    tap: TimingTap;
    readonly from: number;
    readonly to: number;
    readonly id: number | undefined;
  }[] = [];
  const writeLine = (entry: (typeof waiting)[number]) => {
    const line = slowTapLine(entry.tap);
    if (line !== null) ports.write(line);
  };
  const write = (entry: (typeof waiting)[number]) => {
    const index = waiting.indexOf(entry);
    if (index === -1) return;
    waiting.splice(index, 1);
    writeLine(entry);
  };
  return {
    missed: (id, frames) => {
      const entry = waiting.find((one) => one.id === id);
      if (entry === undefined) return false;
      entry.tap = { ...entry.tap, missed: { ...entry.tap.missed, ...frames } };
      return true;
    },
    settled: (tap, from, to, id) => {
      if (!timingBudgetExceeded(tap)) return;
      const entry = { tap, from, to, id };
      waiting.push(entry);
      ports.later(TAP_BLOCKS_WAIT_MS, () => write(entry));
    },
    block: (startTime, durationMs) => {
      for (const entry of waiting)
        if (startTime <= entry.to && startTime + durationMs >= entry.from)
          entry.tap = {
            ...entry.tap,
            longestJsBlockMs: Math.max(entry.tap.longestJsBlockMs ?? 0, durationMs),
          };
    },
    flush: () => {
      for (const entry of waiting.splice(0)) writeLine(entry);
    },
  };
};

const readsText = (screen: TimingScreen): string =>
  screen.reads?.length
    ? screen.reads.map((read) => `${read.operation} ${timingDuration(read.durationMs)}`).join(", ")
    : "none";

/** At the budget is on time. */
export const screenBudgetExceeded = (screen: TimingScreen): boolean =>
  screen.firstFrameMs > TIMING_BUDGETS.screen.firstFrameMs ||
  screen.contentMs > TIMING_BUDGETS.screen.contentMs;

export const slowScreenLine = (screen: TimingScreen): string | null => {
  const budget = TIMING_BUDGETS.screen;
  if (!screenBudgetExceeded(screen)) return null;
  return `Slow screen ${screen.route}: first frame ${firstFrameText(screen.firstFrameMs, screen.jsFirstFrameMs)}, content ${timingDuration(screen.contentMs)} (budget ${budget.firstFrameMs} ms / ${budget.contentMs} ms); reads: ${readsText(screen)}`;
};

/** A long-press menu opened: its own line, written for every menu, not only slow ones (#1555). */
export interface TimingLongPressMenu {
  /** The route or surface (Now Playing) the menu opened on. */
  readonly from: string;
  /** The hold delay the press waited for (Settings › Appearance › Touch). */
  readonly delayMs: number;
  /** From the delay elapsing to the menu's first frame: on screen when [jsFirstFrameMs] is set. */
  readonly firstFrameMs: number;
  readonly jsFirstFrameMs?: number;
  /**
   * From the delay elapsing to the frame the UI thread showed the veil in, for a menu prepared
   * during the hold (#1611); unset when JS showed it with the card.
   */
  readonly veilMs?: number;
  /**
   * The tap's step still settling when the press opened the menu (#1641), as "push to /artist/12":
   * the menu was timed beside it. Unset on a settled screen.
   */
  readonly during?: string;
  readonly background?: readonly string[];
  readonly offline?: boolean;
  readonly longestJsBlockMs?: number;
  /** The UI frames the menu's entrance missed; null when the native side never answered. */
  readonly frames: Omit<TimingFrames, "motion"> | null;
  readonly renders?: readonly TimingRender[];
}

export const longPressMenuLine = (menu: TimingLongPressMenu): string => {
  const budget = TIMING_BUDGETS.longPressMenu.firstFrameMs;
  const slow = menu.firstFrameMs > budget;
  const context = [
    ...(menu.veilMs === undefined ? [] : [`veil ${timingDuration(menu.veilMs)} after the delay`]),
    ...(menu.during === undefined ? [] : [`during ${menu.during}`]),
    `meanwhile: ${menu.background?.length ? menu.background.join(", ") : "none"}`,
    ...(menu.offline ? ["offline"] : []),
    `longest JS block ${timingDuration(menu.longestJsBlockMs ?? 0)}`,
    menu.frames === null
      ? "UI frames not measured"
      : `UI frames missed ${menu.frames.count} (longest gap ${timingDuration(menu.frames.longestGapMs)})`,
  ].join("; ");
  return `${slow ? "Slow long-press menu" : "Long-press menu"} on ${menu.from}: delay ${timingDuration(menu.delayMs)}, then first frame ${timingDuration(menu.firstFrameMs)} after it${menu.jsFirstFrameMs === undefined ? "" : ` on screen (JS ${timingDuration(menu.jsFirstFrameMs)})`} (budget ${budget} ms); ${context}${rendersText(menu.renders)}`;
};

/** Median averages the two middle values; p90 uses nearest rank (including one sample). */
const distribution = (values: readonly number[]): string => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!;
  return `median ${timingDuration(median)} p90 ${timingDuration(sorted[Math.ceil(sorted.length * 0.9) - 1]!)}`;
};

/** "push on /albums 9, tab on / 3", most first: the timed kinds by the screen they began on. */
const timedByScreen = (measurements: readonly TimingMeasurements[]): string => {
  const totals = new Map<string, number>();
  for (const { kind, screen } of measurements) {
    if (screen === undefined) continue;
    const name = `${KIND_NAMES[kind]} on ${screen}`;
    totals.set(name, (totals.get(name) ?? 0) + 1);
  }
  return [...totals]
    .sort(([, a], [, b]) => b - a)
    .map(([name, count]) => `${name} ${count}`)
    .join(", ");
};

/**
 * "timed 12 of 69 interactions: …; counted only 57: …" (#2786): the share of the use Wave timed.
 * Its parts follow the older ones, so a reader of older logs passes over them.
 */
const interactionParts = (
  measurements: readonly TimingMeasurements[],
  counted: readonly InteractionCount[],
): string[] => {
  const untimed = counted.reduce((sum, { count }) => sum + count, 0);
  const timed = timedByScreen(measurements);
  const parts = [
    `timed ${measurements.length} of ${measurements.length + untimed} interactions${timed && `: ${timed}`}`,
  ];
  if (untimed > 0)
    parts.push(
      `counted only ${untimed}: ${counted.map(({ kind, screen, count }) => `${COUNTED_KIND_NAMES[kind]} on ${screen} ${count}`).join(", ")}`,
    );
  const unknown = counted.filter(({ kind }) => kind === "unknown");
  const felt = unknown.flatMap(({ screen, count, felt: pressed }) =>
    pressed === undefined ? [] : [`${pressed} of ${count} on ${screen}`],
  );
  if (felt.length > 0) parts.push(`unknown that a control felt: ${felt.join(", ")}`);
  return parts;
};

/** "14:02" on the phone's clock, for a line that says since when it counts. */
export const clockTime = (at: number): string => {
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
};

/** No summary without an interaction, even when a screen or a hitch was recorded. */
export const speedSummaryLine = (window: TimingWindow): string | null => {
  const measurements = window.measurements ?? window.taps;
  const total = measurements.length;
  const counted = window.interactions ?? [];
  if (total === 0 && counted.length === 0) return null;
  const parts = [
    `Speed since ${clockTime(window.since)} (Wave ${window.version} @ ${window.commit}): ${total} taps`,
  ];
  for (const kind of Object.keys(KIND_NAMES) as TimingKind[]) {
    const taps = measurements.filter((tap) => tap.kind === kind);
    if (taps.length === 0) continue;
    // First frame leads: it's the budget every tap kind is judged by (#1347), on screen where
    // Android's frame timing saw it, with JS's frame second (#1569).
    const frames = taps.flatMap((tap) => tap.firstFrameMs ?? []);
    const onScreen = taps.filter(
      (tap) => tap.firstFrameMs !== undefined && tap.jsFirstFrameMs !== undefined,
    ).length;
    const milestones = [
      ["first frame", frames, onScreen > 0 && onScreen < frames.length ? onScreen : null],
      [
        "JS first frame",
        onScreen > 0 ? taps.flatMap((tap) => tap.jsFirstFrameMs ?? tap.firstFrameMs ?? []) : [],
        null,
      ],
      ["response", taps.flatMap((tap) => tap.responseMs ?? []), null],
    ] as const;
    const summary = milestones
      .filter(([, values]) => values.length > 0)
      .map(([name, values, seen]) => {
        const notes = [
          ...(values.length === taps.length ? [] : [`${values.length} measured`]),
          ...(seen === null ? [] : [`${seen} on screen`]),
        ];
        return `${name}${notes.length ? ` (${notes.join(", ")})` : ""} ${distribution(values)}`;
      })
      .join(", ");
    parts.push(`${KIND_NAMES[kind]} ${taps.length} ${summary || "response not observed"}`);
  }
  const screens = new Map<string, TimingScreen[]>();
  for (const screen of window.screens) {
    const group = screens.get(screen.route) ?? [];
    group.push(screen);
    screens.set(screen.route, group);
  }
  for (const [route, samples] of screens) {
    parts.push(
      `screen ${route} content ${distribution(samples.map((screen) => screen.contentMs))}, missed frames ${samples.reduce((sum, screen) => sum + (screen.missedFrames ?? 0), 0)}`,
    );
  }
  const hitches = window.hitches ?? [];
  parts.push(
    `slow ${measurements.filter(timingBudgetExceeded).length}, lost ${window.lostTaps ?? 0}, hitches ${hitches.length} (longest ${timingDuration(hitches.reduce((max, ms) => Math.max(max, ms), 0))})`,
    ...(window.interactions === undefined ? [] : interactionParts(measurements, counted)),
  );
  return parts.join("; ");
};

/**
 * Android's Back came while JS still held a touch: its end never reached JS (Android drops the
 * events of a view removed under the finger, as a slot's long press into edit mode does). No
 * finger is on Wave's screen when Back comes, so what Back begins counts from the press (#1488).
 */
export const lostTouchEndLine = (ageMs: number): string =>
  `Back pressed ${timingDuration(ageMs)} after a touch whose end Wave never heard: Back counts from itself`;

/** Count late callbacks, not inferred display slots. The interval comes from the display. */
export const lateFrame = (gapMs: number, intervalMs: number): boolean =>
  Number.isFinite(gapMs) &&
  Number.isFinite(intervalMs) &&
  intervalMs > 0 &&
  gapMs > TIMING_BUDGETS.lateFrameFactor * intervalMs;

/** Native FreezeWatch keeps this shape and these thresholds in step. */
export const hitchLine = (
  thread: "JS" | "main",
  durationMs: number,
  route?: string,
  stack?: string,
): string | null => {
  if (
    !Number.isFinite(durationMs) ||
    durationMs < TIMING_BUDGETS.hitchMs ||
    durationMs >= TIMING_BUDGETS.freezeMs
  )
    return null;
  return `${thread} thread busy ${(Math.round(durationMs / 100) / 10).toFixed(1)} s${route ? ` on ${route}` : ""}${stack ? `\n${stack}` : ""}`;
};

export interface TimingFrames {
  readonly count: number;
  readonly longestGapMs: number;
  /**
   * The part of the transition after its motion started, when the motion started after the
   * screen's first frame (a held row's menu, #1611): the gaps that began at or after its start.
   */
  readonly motion?: Omit<TimingFrames, "motion">;
}

export const missedFramesLine = (
  transition: { readonly kind: TimingKind; readonly to: string },
  lane: "JS" | "UI",
  frames: TimingFrames,
): string | null => {
  if (frames.count <= 0) return null;
  return lateFramesLine(transition, { [lane]: frames });
};

/** A gap this long on either thread is a stutter to notice; shorter ones only count (#3390). */
const STUTTER_MS = 100;

/** Whether a transition's late frames on either thread are worth a line of their own. */
export const stuttered = (lanes: LaneFrames): boolean =>
  Math.max(
    lanes.JS?.longestGapMs ?? 0,
    lanes.UI?.longestGapMs ?? 0,
    lanes.UI?.motion?.longestGapMs ?? 0,
  ) >= STUTTER_MS;

/** One line for a transition's late frames on both threads, or null when neither missed any. */
export const lateFramesLine = (
  transition: { readonly kind: TimingKind; readonly to: string },
  lanes: LaneFrames,
): string | null => {
  const text = laneText(lanes);
  if (text === "") return null;
  const name = KIND_NAMES[transition.kind];
  return `${name[0]!.toUpperCase()}${name.slice(1)} to ${transition.to} ${text}`;
};
