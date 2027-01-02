/**
 * Background work's turns (Core's `createBackgroundWork`, #315): startup
 * work (the scan, resumed imports, sync, priming playlists, resumed
 * downloads) waits until the first screen has globally settled and quiet frames have passed
 * (or, with Wave in the background, for free turns alone), and work in
 * slices (a scan's saves, a sync's database steps, a rescan on return) takes
 * each slice on a free turn, after the owner's touch and the motion it
 * started, never holding the JavaScript thread for a tap.
 */
import { createWorkTurn } from "./workTurn";
import {
  installWhenFreeScheduler,
  scheduleWhenFree as backgroundWorkWhenFree,
} from "./backgroundWorkTurns";
import { runReplayPassesWith, yieldReplaysWith } from "@wave/client/db/offThreadReads";
import {
  BACKGROUND_WORK_LIMITS,
  createBackgroundWork,
  createJsBlockLog,
  suspendedMs,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { AppState, type GestureResponderEvent } from "react-native";

import { holdAppLogWhile, speedLine } from "@/log/appLog";
import { countBlock, countSlice } from "@/log/speedCounts";
import { SPEED_LOG } from "@/log/speedLogMode";
import { waitBackgroundReadsWith } from "@/library/backgroundReads";
import { runLibraryWritesWith } from "@/library/libraryWrites";
import {
  activeTiming,
  isScreenSettled,
  onScreenSettled,
  onTimingTransition,
  timingJsBlock,
  timingRender,
  timingRoute,
} from "./timing";
import { createFingerDown } from "./fingerDown";
import { interactionPlace } from "./interactionCounts";
import { menuPress } from "./menuPress";
import { renderedComponents } from "./renderedComponents";
import { sendJsEntriesTo } from "./startJsEntries";
import { createStartupWork } from "./startupWork";
import { BackgroundWorkName, shareSlicesWith } from "./stepped";

import { WaveAppLog } from "@/native/waveAppLog";
import { openWhileBackgrounded, settledTurn } from "./settledWork";

import { perfMark, registerPerfMeta } from "@/perf/perf";

const pausedMs = (from: number, to: number): number => {
  try {
    return WaveAppLog?.pausedMs?.(from, to) ?? 0;
  } catch {
    return 0;
  }
};

/**
 * A JS block over 50 ms while a screen is shown writes one app log line
 * naming the work (#1350, #1359): the slice it ran in, else the named work
 * still running, else "startup" before the first screen settled, with the step
 * startup had reached (#1434), else none.
 */
const blocks = createJsBlockLog({
  write: (line) => speedLine("warn", line, "JS block"),
  screen: () => (SPEED_LOG !== "off" && AppState.currentState === "active" ? timingRoute() : null),
  // A block that spans Wave leaving the screen is a paused process (#1446); JS hears that only
  // after the block, so each is judged a moment after it's reported.
  later: (ms, run) => {
    setTimeout(run, ms);
  },
  pausedMs,
  ...(SPEED_LOG === "new"
    ? {
        tally: countBlock,
        place: interactionPlace,
        doing: () => activeTiming()?.kind ?? null,
        rendered: renderedComponents,
      }
    : {}),
});
// A block nothing named held says what kind of work it was: a timer, a native event, Effect
// work, or React rendering or running its effects (#1531).
sendJsEntriesTo(blocks);
let active = (AppState.currentState ?? "active") === "active";
AppState.addEventListener("change", (state) => {
  const now = state === "active";
  if (now === active) return;
  active = now;
  if (now) blocks.returned(performance.now());
  else blocks.left(performance.now());
});

// Blocks before the first screen settles, with no named work, are startup's.
if (isScreenSettled()) blocks.firstSettled(performance.now());
else {
  const stop = onScreenSettled(() => {
    if (!isScreenSettled()) return;
    blocks.firstSettled(performance.now());
    stop();
  });
}

/** Startup reached [name] (#1434): an unnamed block before the first settle says so. */
export const startupStep = (name: string): void => blocks.startupStep(name, performance.now());

/**
 * Runs [run] now as a slice of [name]'s work, for the block log: a continuation after an
 * `await`, which no free turn gave, still says whose it is. Returns what [run] returns.
 */
export const inSlice = <A>(name: string, run: () => A): A => {
  const startedAt = performance.now();
  try {
    return run();
  } finally {
    blocks.sliceRan(name, startedAt, performance.now() - startedAt);
  }
};

/**
 * A screen or section rendered from [startedAt] until its commit's layout effects (#1423): a
 * long task meanwhile names it ("rendering Settings") when it held more of the task than any
 * slice. Writes nothing by itself.
 */
export const renderRan = (
  name: string,
  startedAt: number,
  durationMs: number,
  renderMs?: number,
  commitMs?: number,
  cause?: string,
  /** What a navigation's line counts, when not [durationMs]: a route's own time (#2399). */
  timedMs?: number,
): void => {
  blocks.renderRan(name, startedAt, durationMs);
  // A navigation's line names every slow render in its window, not only a block's (#1569).
  timingRender(name, startedAt, timedMs ?? durationMs, renderMs, commitMs, cause);
};

/**
 * A frozen or hidden screen showed again without rendering, re-running its layout effects from
 * [startedAt] (#1490): a long task meanwhile names it ("showing tab:playlists again"), weighed
 * as a render is. Writes nothing by itself.
 */
export const shownAgain = (name: string, startedAt: number, durationMs: number): void =>
  blocks.shownAgain(name, startedAt, durationMs);

// An off-thread read's replay builds its queries and maps its rows on the JS thread, in passes
// and in steps of 8 ms that yield to a new task between them (#1435); each is named here, by
// the name its caller gives if any (#1451).
runReplayPassesWith((run, name) => inSlice(name ?? "Library read replay", run));
// A Library write holds the JS thread for its whole transaction: a long one names itself.
runLibraryWritesWith((operation, run) => inSlice(`Library write: ${operation}`, run));

/**
 * Runs [run], [name]'s asynchronous work, saying to the block log that it runs until its promise
 * settles: a block meanwhile with no slice of its own is put down to it.
 */
export const namedAsyncWork = <A>(name: string, run: () => Promise<A>): Promise<A> => {
  const ended = blocks.workBegan(name, performance.now());
  const end = () => ended(performance.now());
  return run().finally(end);
};

const backgrounded = () => AppState.currentState === "background";
export const scheduleWorkTurn = createWorkTurn(
  backgrounded,
  WaveAppLog?.backgroundTurn?.bind(WaveAppLog),
);
yieldReplaysWith(() => new Promise<void>((resolve) => scheduleWorkTurn(0, resolve)));

const work = createBackgroundWork({
  // The perf build's marks and React Native's startup timings use this clock too.
  now: () => performance.now(),
  schedule: scheduleWorkTurn,
  sliceRan: (name, startedAt, durationMs) => {
    blocks.sliceRan(name, startedAt, durationMs);
    countSlice(name, durationMs);
  },
});
installWhenFreeScheduler((run, name) => work.whenFree(named(name, run)));

/** Whether a finger is on Wave now, from the same root touches (Home's snapshot holds its swap). */
export const fingerDown = createFingerDown({
  takeoverMs: BACKGROUND_WORK_LIMITS.takeoverMs,
  schedule: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
});

// The log writes its batches as background work runs: after the finger and the motion it started.
holdAppLogWhile(
  () => !work.quiet(),
  () => fingerDown.isDown() || work.transitionInFlight(),
);

// A finger down on a row with a long-press menu holds every slice, frame-paced work too, until it
// lifts or the menu draws its first frame (#1652): no job lands between the touch and the menu.
menuPress.subscribe(() => {
  if (menuPress.current() === null) work.menuPressEnded();
  else work.menuPressStarted();
});

// A background job's read whose answer comes back during that press runs none of its JS steps
// until the press is over (#1652): the reads it started before the touch wait too.
waitBackgroundReadsWith(() =>
  work.menuPressHeld() ? new Promise<void>((resolve) => work.afterMenuPress(resolve)) : null,
);

// Every stepped slice in the app runs here, within the scheduler's 8 ms.
shareSlicesWith(work.runSlice);

// A tap's transition holds every slice until it settles (or is cancelled by the next tap).
onTimingTransition((event) => {
  if (event.phase === "start") work.transitionStarted();
  else work.transitionEnded();
});

/** RN reports JS blocks over 50 ms as long tasks where it supports them; elsewhere, slices alone. */
type LongTask = { startTime: number; duration: number };
const Observer = (
  globalThis as {
    PerformanceObserver?: {
      new (callback: (list: { getEntries(): LongTask[] }) => void): {
        observe: (options: { type: string }) => void;
        disconnect: () => void;
      };
      supportedEntryTypes?: readonly string[];
    };
  }
).PerformanceObserver;
if (SPEED_LOG !== "off" && Observer?.supportedEntryTypes?.includes("longtask")) {
  const observer = new Observer((list) => {
    for (const entry of list.getEntries()) {
      blocks.longTask(entry.startTime, entry.duration);
      const { startTime, duration } = entry;
      const worked = duration - suspendedMs(startTime, duration, pausedMs);
      if (worked > 0) timingJsBlock(startTime, worked);
    }
  });
  try {
    observer.observe({ type: "longtask" });
  } catch {
    observer.disconnect();
  }
}

/**
 * Marks that [name] got its turn now: what runs next, and its awaited continuations, are its work
 * in the block log, for [forMs] (`TURN_WORK_MS` by default). The scheduler's free turns mark
 * themselves; frame-paced ones call it (#1447).
 */
export const workTurnTaken = (name: string, forMs?: number): void =>
  blocks.turnTaken(name, performance.now(), forMs);

/**
 * Gives [name] its free turn, marked for the block log (what runs on it may be awaited code, for
 * [forMs], `TURN_WORK_MS` by default).
 */
const named = (name: string, run: () => void, forMs?: number) => (): void => {
  workTurnTaken(name, forMs);
  run();
};

// Back in the foreground, the owner is about to tap: work waits as after a touch. Gone to the
// background, no finger is on Wave, whatever touch end went unheard.
AppState.addEventListener("change", (state) => {
  if (state === "active") work.resumed();
  else {
    work.touchEnded();
    fingerDown.ended();
    menuPress.lifted();
  }
});

// Headless starts (Android Auto with no activity) report "background" too.
export const settledOrAway = openWhileBackgrounded(
  { settled: isScreenSettled, subscribe: onScreenSettled },
  {
    backgrounded,
    subscribe: (listener) => {
      const subscription = AppState.addEventListener("change", listener);
      return () => subscription.remove();
    },
  },
);

const startupWork = createStartupWork({
  now: () => performance.now(),
  intervalMs: () => {
    try {
      return WaveAppLog?.timingFrameIntervalMs?.() ?? 0;
    } catch {
      return 0;
    }
  },
  isSettled: isScreenSettled,
  interacting: () => !work.quiet(),
  backgrounded,
  subscribe: settledOrAway.subscribe,
  request: (run) => requestAnimationFrame(run),
  cancel: cancelAnimationFrame,
  whenFree: work.whenFree,
});
let startupStarted = 0;

/**
 * Startup starts keep their registration order, after global settlement and quiet frames. A
 * block in a start, or in the work it leaves running, names it as "startup <name>" (#1434), or
 * just <name> when its turn came long after startup (Core's `startupWork`, #1432).
 */
export const afterFirstSettled = (name: string, start: () => void): (() => void) =>
  startupWork.whenFree(() => {
    const work = blocks.startupWork(name, performance.now());
    workTurnTaken(work);
    startupStarted++;
    perfMark("startup.started", name);
    inSlice(work, start);
  });

let contentSeen = false;

/** First-content perf milestone only. It never releases startup work. */
export const firstContentShown = (): void => {
  if (contentSeen) return;
  contentSeen = true;
  startupStep("first content shown");
  requestAnimationFrame(() => {
    perfMark("startup.content");
    work.contentShown();
  });
};

/** Runs [run], [name]'s work, on the next free turn; returns the cancel. */
export const whenFree = (run: () => void, name: string): (() => void) =>
  backgroundWorkWhenFree(run, name);

/** Resolves on the next free turn, for [name]'s work. */
export const freeTurn = (name: string): Promise<void> =>
  new Promise((resolve) => whenFree(resolve, name));

/**
 * Resolves on the next free turn for [name]'s work, which names its continuations after an
 * `await` itself (`inSlice`): to the block log, only the turn's own task is [name]'s, so a render
 * or a read in the second after it is not put down to it (#1449).
 */
export const freeTurnAlone = (name: string): Promise<void> =>
  new Promise((resolve) => work.whenFree(named(name, resolve, 0)));

/** Waits for the next free turn, for the fiber's `BackgroundWorkName`; interrupted, it gives the turn up. */
export const freeTurnEffect: Effect.Effect<void, never, BackgroundWorkName> = Effect.flatMap(
  Effect.service(BackgroundWorkName),
  (name) =>
    Effect.callback<void>((resume) => {
      const cancel = whenFree(() => resume(Effect.void), name);
      return Effect.sync(cancel);
    }),
);

/**
 * The next turn, for the steps of a read whose screen is open and waiting for it: unlike a free
 * turn it waits for no quiet after a touch and in no queue, as a replayed read's passes don't.
 */
export const screenTurnEffect: Effect.Effect<void> = Effect.callback<void>((resume) => {
  const cancel = scheduleWorkTurn(0, () => resume(Effect.void));
  return Effect.sync(cancel);
});

/** Startup jobs recheck global settlement/quietness at every resumable boundary. */
export const startupTurn = (name: string): Promise<void> =>
  new Promise((resolve) => startupWork.whenFree(named(name, resolve)));
const startupTurnFrom = (
  take: (run: () => void) => () => void,
): Effect.Effect<void, never, BackgroundWorkName> =>
  Effect.flatMap(Effect.service(BackgroundWorkName), (name) =>
    Effect.callback<void>((resume) => {
      const cancel = take(named(name, () => resume(Effect.void)));
      return Effect.sync(cancel);
    }),
  );
export const startupTurnEffect = startupTurnFrom(startupWork.whenFree);

/** A startup turn for a scan's batches: several share one quiet window (`whenFreeInWindow`). */
export const scanTurnEffect = startupTurnFrom(startupWork.whenFreeInWindow);

/** The gate frame-paced work (recommendations) shares: a tap's transition holds it. */
export const backgroundTransition = {
  inFlight: work.transitionInFlight,
  after: work.afterTransition,
};

/** The root view's touches, which background work waits out. */
export const touchStarted = (): void => {
  blocks.touched(performance.now());
  work.touchStarted();
  fingerDown.started();
};
export const touchEnded = (event: GestureResponderEvent): void => {
  blocks.touched(performance.now());
  // Another finger still down keeps the touch going.
  if (event.nativeEvent.touches.length !== 0) return;
  work.touchEnded();
  fingerDown.ended();
  menuPress.lifted();
};

/**
 * React Native cancels the root's touch when a native scroll or a gesture
 * handler takes it over, with the finger still down, and the lift then goes
 * unheard: background work goes on waiting, for Core's `takeoverMs` at most.
 */
export const touchTakenOver = (): void => {
  work.touchTakenOver();
  fingerDown.takenOver();
  // A scroll took the finger: no menu opens from it.
  menuPress.lifted();
};

// A perf build's runs record when startup work went and how long slices waited.
registerPerfMeta("startup", () => {
  const stats = work.stats();
  return {
    contentAt: stats.contentAt === null ? null : Math.round(stats.contentAt),
    contentCapped: stats.contentCapped,
    startedPieces: startupStarted,
  };
});
registerPerfMeta("backgroundWork", () => {
  const { slices, longestWaitMs, forcedSlices, longestSliceMs, overBudget, stepped } = work.stats();
  const all = Object.values(stepped).reduce(
    (sum, work) => ({
      slices: sum.slices + work.slices,
      steps: sum.steps + work.steps,
      ms: sum.ms + work.ms,
    }),
    { slices: 0, steps: 0, ms: 0 },
  );
  const perSlice = (work: { slices: number; steps: number; ms: number }) =>
    work.slices === 0
      ? { steps: 0, ms: 0 }
      : { steps: Math.round(work.steps / work.slices), ms: +(work.ms / work.slices).toFixed(2) };
  return {
    slices,
    longestWaitMs: Math.round(longestWaitMs),
    forcedSlices,
    longestSliceMs: Math.round(longestSliceMs),
    // "scan 2, sync 1": the slices past 8 ms, by work (a step too long to split).
    overBudget: Object.entries(overBudget)
      .map(([name, count]) => `${name} ${count}`)
      .join(", "),
    // What a stepped slice comes to (#1579): its steps and the time it held the thread.
    stepsPerSlice: perSlice(all).steps,
    msPerSlice: perSlice(all).ms,
    // "Home artist graph: 14 slices of 2210 steps and 5.9 ms, 83 ms": each work's stepped slices.
    stepped: Object.entries(stepped)
      .map(([name, work]) => {
        const each = perSlice(work);
        return `${name}: ${work.slices} slices of ${each.steps} steps and ${each.ms} ms, ${Math.round(work.ms)} ms`;
      })
      .join("; "),
  };
});

/** Optional work waits for settlement (at most 3 s), then a free turn; backgrounding opens it early. */
export const settledTurnEffect = Effect.flatMap(Effect.service(BackgroundWorkName), (name) =>
  settledTurn({ ...settledOrAway, schedule: (run) => whenFree(run, name) }),
);
