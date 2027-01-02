/** Every-build timing adapter. No render counters, row observers or idle frame loop. */
import {
  clockTime,
  missedFramesLine,
  type TimingFrames,
  type LostTapReason,
  type TimingKind,
} from "@wave/core";
import { AppState, type GestureResponderEvent } from "react-native";

import { speedLine, timingBuild } from "@/log/appLog";
import { takeSpeedCounts } from "@/log/speedCounts";
import { SPEED_LOG } from "@/log/speedLogMode";
import { setLongPressTiming } from "@/motion/longPressTiming";
import { onSlowLibraryRead } from "@/log/slowLibraryReads";
import { WaveAppLog } from "@/native/waveAppLog";
import { online } from "@/native/waveNative";
import { PERF_ENABLED, perfMark, registerInputLoad } from "@/perf/perf";

import { interactionCounter, showInteractionSurface } from "./interactionCounts";
import { createTransitionFrames } from "./transitionFrames";
import { createLinkTapMonitor } from "./linkTapMonitor";
import { menuPress as menuRowPress } from "./menuPress";
import { createTimingSession, observedLoad } from "./timingSession";

const background = new Map<string, () => string | null>();
const activeWork = () => [...background.values()].flatMap((read) => read() ?? []);
let perfPlaying: (() => boolean) | undefined;
export const registerPerfPlayback = (read: () => boolean): void => {
  perfPlaying = read;
  registerInputLoad(() => JSON.stringify(observedLoad(activeWork(), read())));
};
let takeSound: ((since: string) => readonly string[]) | undefined;
/** Tap to sound's line goes with the summary (`playback/soundLog.ts`). */
export const registerSoundSummary = (take: typeof takeSound): void => {
  takeSound = take;
};
const session = createTimingSession({
  ...(PERF_ENABLED ? { attempt: (stamp) => perfMark("interaction", JSON.stringify(stamp)) } : {}),
  now: () => performance.now(),
  wallNow: Date.now,
  write: (line, kind) => speedLine("info", line, kind),
  folds: SPEED_LOG === "new",
  counted: (since) => {
    const from = clockTime(since);
    return [...takeSpeedCounts(from), ...(takeSound?.(from) ?? [])];
  },
  context: () => ({
    background: activeWork(),
    ...(PERF_ENABLED ? { playing: perfPlaying?.() ?? null } : {}),
    offline: !online(),
  }),
  build: timingBuild,
  interactions: interactionCounter,
  later: (ms, run) => {
    setTimeout(run, ms);
  },
});

const linkTaps = createLinkTapMonitor({
  later: (callback, ms) => setTimeout(callback, ms),
  cancel: (timer) => clearTimeout(timer),
  lost: (line) => {
    session.lost();
    speedLine("warn", line);
  },
});
export const timingLinkNavigated = (id: number | undefined): void => {
  if (id !== undefined) linkTaps.navigated(id);
};
export const noteTimingLinkFailure = (id: number, reason: LostTapReason): void =>
  linkTaps.reason(id, reason);
export const noteTimingLinkClose = linkTaps.closeTakenOver;

/** Register cheap existing state; never read the database to explain a slow tap. */
export const registerTimingBackground = (name: string, read: () => string | null): void => {
  background.set(name, read);
};
/** A work item starting/ending in the timing window is retained even when it ends before settlement. */
export const timingBackgroundChanged = (): void => session.backgroundChanged();

/**
 * On Android the touch's timestamp is MotionEvent.getEventTime() (SystemClock.uptimeMillis,
 * CLOCK_MONOTONIC in ms: TouchEvent.kt, TouchesHelper.kt), and performance.now() is
 * NativePerformance::now, std::chrono::steady_clock since boot (also CLOCK_MONOTONIC). Same
 * clock, so a touch JS hears late behind a blocked thread still counts its wait (#1347).
 */
export const timingTouch = ({ nativeEvent }: GestureResponderEvent): void =>
  session.touch(
    nativeEvent.timestamp,
    nativeEvent.touches.length <= 1,
    nativeEvent.pageX,
    nativeEvent.pageY,
  );
/** The lift's native timestamp, on the same clock: what the press's step counts from (#1600). */
export const timingTouchEnded = ({ nativeEvent }: GestureResponderEvent): void => {
  // Another finger still down keeps the touch going.
  if (nativeEvent.touches.length === 0)
    session.touchEnded(nativeEvent.timestamp, nativeEvent.pageX, nativeEvent.pageY);
};
/** A native scroll or gesture took the touch over: its lift goes unheard, so this is its end. */
export const timingTouchTakenOver = (): void => session.touchEnded();
/**
 * The step under way dispatched its navigation action (expo-router's routing queue handed it to the
 * navigation reducer, `TimingDispatchProbe`),
 * or Now Playing's spring started: the line's `dispatch +… ms` (#1600).
 */
export const timingDispatched = session.dispatched;
export const hasTimingTouch = session.hasTouch;
/**
 * Android's Back came. Every Back listener calls this first, since the first to consume Back
 * stops the rest: a touch whose end JS never heard is dropped, so what Back begins counts from
 * Back (#1488).
 */
export const timingBackPressed = session.backPressed;

let surface: string | undefined;
export const setTimingSurface = (name: string | undefined): void => {
  surface = name;
  showInteractionSurface(name);
};
export const beginTiming = (kind: TimingKind, to: string): number => {
  const id = session.beginTouched(kind, to, surface);
  if (surface === "Now Playing" && (kind === "artistLink" || kind === "albumLink"))
    linkTaps.begin(id, { kind, from: surface, to });
  return id;
};
/**
 * The long press whose menu is being timed (#1555): its `Press` and its step. Only the newest:
 * a later step supersedes it in the session, and its stale callbacks then match nothing.
 */
let menuPress: { readonly key: number; readonly id: number } | null = null;
/** A prepared menu's veil the UI thread showed before JS heard its delay (#1611). */
let veiledEarly: { readonly key: number; readonly atMs: number } | null = null;
/** An admitted long press whose menu never shows (an async menu that failed) stops holding the screen. */
const MENU_SHOWN_WITHIN_MS = 3000;

/**
 * The long press of the `Press` known as [key] passed its [delayMs] hold and its handler is about
 * to run: a menu it opens is timed from the finger down at [touchAt] (the touch's native
 * timestamp, see `timingTouch`), its first frame counted from the delay elapsing. Its UI frames
 * count apart from then (`timingMotionStarted`): those are the menu's entrance's.
 */
const beginLongPressTiming = (key: number, touchAt: number, delayMs: number): void => {
  const now = performance.now();
  const at = Number.isFinite(touchAt) && touchAt <= now ? touchAt : now - delayMs;
  // A tap's step still settling goes on: this menu is timed beside it (#1641).
  const id = session.beginLongPressMenu(at, delayMs, surface);
  menuPress = { key, id };
  // Only this touch's veil: one shown before the finger went down belongs to an older hold.
  if (veiledEarly?.key === key && veiledEarly.atMs >= at) session.veil(id, veiledEarly.atMs);
  veiledEarly = null;
  timingMotionStarted(id, at + delayMs);
  setTimeout(() => {
    if (menuPress?.id === id) cancelLongPressTiming(key);
  }, MENU_SHOWN_WITHIN_MS);
};
/** The long press opened no menu, or was called off: its step ends unmeasured and logs nothing. */
const cancelLongPressTiming = (key: number): void => {
  if (veiledEarly?.key === key) veiledEarly = null;
  if (menuPress?.key !== key) return;
  session.dismiss(menuPress.id);
  menuPress = null;
};
/** The UI thread showed the veil of the menu the `Press` known as [key] prepared, at [atMs] (#1611). */
const veilLongPressTiming = (key: number, atMs: number): void => {
  if (menuPress?.key === key) session.veil(menuPress.id, atMs);
  else veiledEarly = { key, atMs };
};
/**
 * The UI thread showed that menu's card at [atMs], before JS opened it: its first frame is the
 * one begun at or after then (`timingUiStarted`), not one after JS's commit.
 */
const cardLongPressTiming = (key: number, atMs: number): void => {
  if (menuPress?.key === key) timingUiStarted(menuPress.id, atMs);
};
setLongPressTiming({
  begin: beginLongPressTiming,
  cancel: cancelLongPressTiming,
  veil: veilLongPressTiming,
  card: cardLongPressTiming,
});
/** The menu a long press on [key] opened is laid out where it settles: its next frame is its first. */
export const timingMenuShown = (key: number | undefined): void => {
  // The menu's first frame ends its press for background work (#1652), timed or not.
  if (key !== undefined) requestAnimationFrame(() => menuRowPress.end(key));
  if (menuPress === null || menuPress.key !== key) return;
  const { id } = menuPress;
  session.response(id);
  awaitFirstFrame(id);
  requestAnimationFrame(() => {
    session.frame(id);
    session.content(id);
  });
};
/** The menu's entrance animation finished: the step ends. */
export const timingMenuEntered = (key: number | undefined): void => {
  if (menuPress === null || menuPress.key !== key) return;
  const { id } = menuPress;
  menuPress = null;
  session.end(id);
};

/** A resolved link/choice continues its original touch window. */
export const continueTiming = (
  kind: "artistLink" | "albumLink" | "goToArtist" | "choiceCard",
  to: string,
): number => {
  const active = session.active();
  if (
    active !== null &&
    ["artistLink", "albumLink", "goToArtist", "choiceCard"].includes(active.kind) &&
    !session.hasTouch()
  ) {
    return kind === "choiceCard" ? session.reclassify(kind, to)! : active.id;
  }
  return beginTiming(kind, to);
};
export const activeTiming = session.active;
export const timingResponse = session.response;
export const timingContent = session.content;
export const timingTransitionEnd = session.end;
/** A tap that opened nothing (an error instead): ends unmeasured, and the screen settles again. */
export const dismissTiming = session.dismiss;
export const onScreenSettled = session.onSettled;
/** A tap's transition starting, settling or cancelled: background work waits it out (#1350). */
export const onTimingTransition = session.onTransition;
/** The route on screen, for the app log's lines. */
export const timingRoute = session.route;
export const isScreenSettled = session.isSettled;
const noteTimingRead = session.read;
// Only slow reads call the subscriber; #581's two-timestamp fast path stays unchanged.
onSlowLibraryRead((read) => noteTimingRead(read.operation, read.durationMs));

/**
 * Step [id] committed now: Android's frame timing reports the frame that drew it, the first frame
 * on screen (#1569). JS's `requestAnimationFrame` after the commit stays its second number. A build
 * without the native observer, or before frame collection started, keeps JS's frame alone.
 */
let firstFramesHeard = false;
/**
 * A commit that shows a tab, a screen or a route is under way (an insertion effect: React's
 * mutation phase, before it hands the tree to the UI thread). The step's first frame is counted
 * from its first such commit: native counts from the mount Fabric schedules next, and takes the
 * first frame the UI thread begins after it (#1569). A layout effect's time would miss a frame
 * that began meanwhile, and a later commit (the route's, after the tab already showed) would
 * skip the frame that drew the tab.
 */
export const timingCommitting = session.committing;
const awaitFirstFrame = (id: number): void => {
  const native = WaveAppLog;
  if (!firstFramesHeard || native?.awaitTimingFirstFrame === undefined) return;
  const { atMs, sinceMs, ui } = session.firstFrameFrom(id);
  // A switch the UI thread made asked already, counting from its own stamp.
  if (ui) return;
  try {
    if (sinceMs === undefined) native.awaitTimingFirstFrame(id, atMs);
    else native.awaitTimingFirstFrame(id, atMs, sinceMs);
    session.drawing(id);
  } catch {
    /* Runtime teardown: the frame on screen goes unmeasured. */
  }
};

/** The finger that swiped [id]'s step in lifted at [atMs]: JS doesn't hear that from a gesture. */
export const timingFingerLifted = session.fingerLifted;

/**
 * The UI thread made [id]'s switch at [atMs], a worklet's frame timestamp (Choreographer's clock,
 * as `timingMotionStarted`'s), with no commit to count from (#1600): Android's frame timing answers
 * with the first frame begun at or after it. Call it from the worklet through `scheduleOnRN`.
 */
export const timingUiStarted = (id: number, atMs: number): void => {
  session.uiStarted(id, atMs);
  const native = WaveAppLog;
  if (!firstFramesHeard || native?.awaitTimingUiFrame === undefined) return;
  try {
    native.awaitTimingUiFrame(id, atMs);
    session.drawing(id);
  } catch {
    /* Runtime teardown: the frame on screen goes unmeasured. */
  }
};

/** A screen or section rendered (`useRenderCost`): a navigation's line names a slow one (#1569). */
export const timingRender = session.render;

/** The commit is timestamped in a layout effect; its first frame is a single rAF. */
export const timingRouteCommitted = (path: string): void => {
  const cold = session.active() === null;
  const id = session.routeCommitted(path);
  if (id === null) return;
  awaitFirstFrame(id);
  requestAnimationFrame(() => {
    session.frame(id);
    if (cold) session.end(id);
  });
};

/** A screen's mount/focus commit, also for two pushes to the same pathname. */
export const timingScreenCommitted = (): void => {
  const active = session.active();
  if (
    active === null ||
    active.kind === "tab" ||
    ["nowPlayingOpen", "nowPlayingClose", "queue", "choiceCard"].includes(active.kind)
  )
    return;
  session.response(active.id);
  awaitFirstFrame(active.id);
  requestAnimationFrame(() => session.frame(active.id));
};

/** A non-router surface (Queue, card, sheet): its commit, next frame and content. */
export const timingSurfaceCommitted = (id: number, ends = true): void => {
  session.response(id);
  awaitFirstFrame(id);
  requestAnimationFrame(() => {
    session.frame(id);
    session.content(id);
    if (ends) session.end(id);
  });
};

/** Called in each native stack's screenListeners, including hardware and gesture pops. */
const nativeTransitions = new Map<string, number>();
/** What a transition's end waits for: the flight that goes with it may land after it. */
let afterMotion = (run: () => void): void => run();
export const endTransitionsAfter = (after: typeof afterMotion): void => {
  afterMotion = after;
};
export const timingStackListeners = {
  transitionStart: (event: { target?: string; data: { closing: boolean } }): void => {
    let active = session.active();
    if (active === null && event.data.closing) {
      timingBackPressed();
      beginTiming("pop", "Back");
      active = session.active();
    }
    if (active !== null && event.target !== undefined)
      nativeTransitions.set(event.target, active.id);
  },
  transitionEnd: (event: { target?: string }): void => {
    if (event.target === undefined) return;
    const id = nativeTransitions.get(event.target);
    nativeTransitions.delete(event.target);
    if (id !== undefined && ![...nativeTransitions.values()].includes(id))
      afterMotion(() => session.end(id));
  },
};

// Cancelling a transition also stops #582's frame counters. Backgrounding never pretends it settled.
let appState = AppState.currentState ?? "active";
AppState.addEventListener("change", (state) => {
  if (state !== "active" && appState === "active") {
    for (const hitch of WaveAppLog?.takeTimingHitches?.() ?? []) session.hitch(hitch);
    session.cancel();
    // Before the summary, which can wait for the frames past a touch on Wave opened again.
    session.forgetTouch();
    // A settled UI result may still be crossing the bridge. Include it before resetting the window.
    if (frameCollection === null) session.leave();
    else void frameCollection.flush().then(() => session.leave());
    nativeTransitions.clear();
  }
  if (state === "active" && appState !== "active") timingRouteCommitted(session.route());
  appState = state;
});

/**
 * A long task the runtime reported (the block log's observer in `backgroundWork.ts` passes each
 * on): the tap under way, or a slow tap's line still waiting, names it as its longest JS block.
 * One observer for the app's lifetime, so a block reported after its tap settled still counts
 * (#1446); absent support is not a measured zero.
 */
export const timingJsBlock = session.jsBlock;

/**
 * The transition's motion started at [atMs], the UI frame's time it started on (a worklet's
 * frame timestamp): its UI frames are counted apart from then, as its motion's ("its motion
 * missed", #1536). For a motion that waits for the screen's first frame (a held row's menu).
 */
const timingMotionStarted = (id: number, atMs: number): void => {
  try {
    WaveAppLog?.markTimingFrames?.(id, atMs);
  } catch {
    /* Runtime teardown, or a build without it: the motion goes unmeasured. */
  }
};

let frameCollection: ReturnType<typeof createTransitionFrames> | null = null;
/** Root lifetime only. The subscription is idle; frame callbacks are tap-scoped. */
export const startTimingFrameCollection = (): (() => void) => {
  const frames = createTransitionFrames({
    now: () => performance.now(),
    request: (callback) => requestAnimationFrame(callback),
    cancel: cancelAnimationFrame,
    // Refresh rate can change during a transition. Unknown support is not measured as 60 Hz.
    intervalMs: () => {
      try {
        return WaveAppLog?.timingFrameIntervalMs?.() ?? 0;
      } catch {
        return 0;
      }
    },
    uiStart: (id, age) => {
      try {
        WaveAppLog?.startTimingFrames?.(id, age);
      } catch {
        /* Runtime teardown. */
      }
    },
    uiStop: (id) => {
      const native = WaveAppLog;
      if (native?.stopTimingFrames === undefined) return Promise.resolve(null);
      return new Promise<TimingFrames | null>((resolve) => {
        const stop = (totals: TimingFrames | null) => {
          clearTimeout(timeout);
          listener.remove();
          resolve(totals);
        };
        const listener = native.addListener("timingFrames", (event) => {
          if (event.id !== id) return;
          const { count, longestGapMs, motion } = event;
          stop(
            !event.measured
              ? null
              : motion == null
                ? { count, longestGapMs }
                : { count, longestGapMs, motion },
          );
        });
        // Runtime teardown may prevent a native answer. This timer exists only during handoff.
        const timeout = setTimeout(() => stop(null), 5000);
        try {
          native.stopTimingFrames!(id);
        } catch {
          stop(null);
        }
      });
    },
    intervalEachFrame: SPEED_LOG === "today",
    report: (event, lanes) => {
      // A menu's frames go in its own line; its JS lane spans the hold, so it has no line.
      if (event.kind === "longPressMenu") {
        session.frames(event.id, (lanes.JS?.count ?? 0) + (lanes.UI?.count ?? 0));
        if (lanes.UI !== undefined) session.uiFrames(event.id, lanes.UI);
        return;
      }
      if (SPEED_LOG === "new") {
        session.lateFrames(event, lanes);
        return;
      }
      for (const lane of ["JS", "UI"] as const) {
        const frames = lanes[lane];
        if (frames === undefined) continue;
        session.frames(event.id, frames.count);
        const line = missedFramesLine(event, lane, frames);
        if (line !== null) speedLine("info", line);
      }
    },
  });
  frameCollection = frames;
  const unsubscribe = SPEED_LOG === "off" ? () => {} : session.onTransition(frames.transition);
  let firstFrame: { remove: () => void } | undefined;
  try {
    firstFrame = WaveAppLog?.addListener("timingFirstFrame", (event) =>
      session.drawn(event.id, event.atMs ?? null),
    );
    firstFramesHeard = firstFrame !== undefined;
  } catch {
    /* A build without the event: first frames stay JS's. */
  }
  return () => {
    unsubscribe();
    firstFrame?.remove();
    firstFramesHeard = false;
    frames.dispose();
    if (frameCollection === frames) frameCollection = null;
  };
};
