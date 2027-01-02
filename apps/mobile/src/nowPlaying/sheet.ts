import {
  activeTiming,
  dismissTiming,
  noteTimingLinkClose,
  beginTiming,
  timingResponse,
  timingTransitionEnd,
  timingSurfaceCommitted,
  timingLinkNavigated,
  setTimingSurface,
  timingDispatched,
  timingUiStarted,
} from "@/lib/timing";
import {
  pressAfterUiTap,
  settleSheet,
  stepNowPlayingSheet,
  type SheetEvent,
  type SheetPhase,
  type SheetSpring,
  type SheetStep,
  SPRINGS,
} from "@wave/core";
import { useSyncExternalStore } from "react";
import { Dimensions } from "react-native";
import { makeMutable, withSpring } from "react-native-reanimated";
import { createSynchronizable, scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { makeExternalStore } from "@wave/client/externalStore";
import { menuTouchOwnership } from "@/motion/heldTouch";
import { dismissAllOverlays } from "@/overlay/overlay";
import { perfMark } from "@/perf/perf";

import { carryVelocity } from "./carryVelocity";
import { createLinkRevealCompletion, followNowPlayingLink } from "./linkClose";

/**
 * Now Playing is a sheet that stays mounted over the app (src/nowPlaying/
 * NowPlayingSheet.tsx), out of sight below the screen while it is closed. A
 * tap on the mini player only starts its spring, so it moves on the next
 * frame; a swipe up drags it under the finger. Core's `stepNowPlayingSheet`
 * decides where each event takes it.
 *
 * A tap on the mini player or on the close handle, and a drag's release, start their spring on
 * the UI thread, from its own copy of the phase, before JS hears of them (#1604): JS is often
 * busy when the finger lifts, and the sheet moves regardless. JS then takes the same step, told
 * the spring is already running, as it does for a drag's start.
 */

/** How far the sheet sits below its open position, in dp: 0 is open, `sheetHeight` is gone. */
export const sheetOffset = makeMutable(Dimensions.get("window").height);

/** The sheet's travel: the window height, kept current by the sheet. */
export const sheetHeight = makeMutable(Dimensions.get("window").height);
/**
 * The same height as JS knows it, for what JS starts: `sheetHeight` changes once the UI thread
 * hears of it, and JS would read the old one until then (#3282).
 */
let travel = Dimensions.get("window").height;
export const nowPlayingTravel = (): number => travel;

/**
 * How far below open the sheet still takes touches. Past it, going back into the mini player,
 * it leaves them to what is under it: the pill that shows there again, and its buttons.
 */
const TOUCHED_TO = 0.75;
export const sheetTouchEdge = makeMutable(Dimensions.get("window").height * TOUCHED_TO);

let phase: SheetPhase = "hidden";
const shown = makeExternalStore(false);
/** The phases by number, for the UI thread's copy. */
const PHASES: readonly SheetPhase[] = ["hidden", "opening", "open", "drag", "closing"];
/**
 * The phase as the UI thread reads it. JS writes it at each step and a worklet as it starts a
 * spring, both at once: a synchronizable, not a shared value whose writes from JS arrive later.
 */
const phaseOnUi = createSynchronizable(0, { fixedType: true });
/** Springs the UI thread started, numbered: JS follows each by its number. */
const uiStarts = createSynchronizable(0, { fixedType: true });
/**
 * The last of them JS followed. While the UI thread is ahead, JS's phase is older than the UI's
 * copy (a late end of an earlier spring), and JS leaves that copy alone until it catches up.
 */
let uiFollowed = 0;

/** A surface whose tap the UI thread takes before the press under it hears the lift. */
export type UiTapSurface = "miniPlayer" | "closeHandle" | "queue";
/**
 * Each surface's UI taps: how many, and when the latest was taken (`performance.now()` there),
 * written in that order by the worklet.
 */
const uiTaps = {
  queue: {
    taps: createSynchronizable(0, { fixedType: true }),
    at: createSynchronizable(0, { fixedType: true }),
  },
  miniPlayer: {
    taps: createSynchronizable(0, { fixedType: true }),
    at: createSynchronizable(0, { fixedType: true }),
  },
  closeHandle: {
    taps: createSynchronizable(0, { fixedType: true }),
    at: createSynchronizable(0, { fixedType: true }),
  },
};
/** How many of each surface's UI taps its presses have answered (JS only: worklets copy `uiTaps`). */
const uiTapsTaken: Record<UiTapSurface, number> = { miniPlayer: 0, closeHandle: 0, queue: 0 };
/** The running spring the UI thread started, as JS followed it: its end ends the step. */
let uiSpring: {
  readonly serial: number;
  readonly closes: boolean;
  readonly timingId: number | undefined;
  readonly generation: number;
} | null = null;
const sheetSettled = makeExternalStore(false);
let motionDone = false;
let motionGeneration = 0;
let contentDrawn = false;
let sheetTimingId: number | undefined;
let editOnNextOpen = false;
const linkReveal = createLinkRevealCompletion({
  committed: (id) => timingSurfaceCommitted(id, false),
  end: timingTransitionEnd,
  current: () => activeTiming()?.id,
  dismiss: dismissTiming,
});

/**
 * A link's destination is the page already showing: under this link's sheet
 * close, or under the menu or swipe it was tapped in.
 */
export const revealNowPlayingLink = (id: number | undefined): "here" | undefined => {
  timingLinkNavigated(id);
  return linkReveal.reveal(id);
};

/** A cold artist link opened nothing (an error shows instead): its timing ends unmeasured. */
export const failNowPlayingLink = (id: number | undefined): void => linkReveal.fail(id);
/** True after the opening spring and first draw, kept through the closing motion. */
export const useNowPlayingSettled = (): boolean =>
  useSyncExternalStore(sheetSettled.subscribe, sheetSettled.get);
const updateSettled = (): void => sheetSettled.set(motionDone && contentDrawn && phase === "open");
const springOpened = (id: number | undefined, generation: number): void => {
  if (generation !== motionGeneration || id !== sheetTimingId) return;
  step({ type: "opened" });
  motionDone = true;
  if (id !== undefined) timingTransitionEnd(id);
  updateSettled();
};
/**
 * Called after the player commit (the sheet's layout effect, and a frame after a spring starts
 * for an open with no commit of its own). The frame after the commit is the open's first frame,
 * as a pushed screen's is (#1537); it used to wait a frame more before it started counting. A
 * frame later its content is reported drawn.
 */
export const nowPlayingContentCommitted = (): void => {
  const id = sheetTimingId;
  const generation = motionGeneration;
  if (!isNowPlayingShown()) return;
  if (id !== undefined) timingSurfaceCommitted(id, false);
  requestAnimationFrame(() => {
    if (generation !== motionGeneration || id !== sheetTimingId) return;
    requestAnimationFrame(() => {
      if (generation !== motionGeneration || id !== sheetTimingId) return;
      contentDrawn = true;
      updateSettled();
    });
  });
};

let afterClose: (() => void) | null = null;

/** Whether Now Playing is on screen at all (open, opening, dragged or leaving). */
export const isNowPlayingShown = shown.get;

/** `isNowPlayingShown`, re-rendering as it changes. */
export const useNowPlayingShown = (): boolean =>
  useSyncExternalStore(shown.subscribe, isNowPlayingShown);

/**
 * Only crossing the visibility boundary wakes covered screens. Neither the
 * opening spring settling nor the closing spring starting changes visibility.
 */
export const onNowPlayingShownChange = (listener: (shown: boolean) => void): (() => void) =>
  shown.subscribe(() => listener(isNowPlayingShown()));

/** Calls `listener` whenever the sheet has just gone out of sight. */
const hiddenListeners = new Set<() => void>();
export const onNowPlayingHidden = (listener: () => void): (() => void) => {
  hiddenListeners.add(listener);
  return () => hiddenListeners.delete(listener);
};

/** Calls `listener` as the sheet starts to open, from out of sight or half way out. */
const openingListeners = new Set<() => void>();
export const onNowPlayingOpening = (listener: () => void): (() => void) => {
  openingListeners.add(listener);
  return () => openingListeners.delete(listener);
};

/** How many listeners follow the sheet's phase and its hiding (a perf build reports it). */
export const nowPlayingListenerCount = (): number => shown.listenerCount() + hiddenListeners.size;

const runAfterClose = (): void => {
  const then = afterClose;
  afterClose = null;
  then?.();
};

let hideWaits: ((hide: () => void) => boolean) | null = null;
/**
 * Closed, the sheet hides only when [waits] calls back, if it says it will (true). Hiding renders
 * the player and wakes the screen under it, which a flight to that screen's page can't have in
 * its middle (#3358). Returns what takes [waits] away.
 */
export const holdNowPlayingHide = (waits: (hide: () => void) => boolean): (() => void) => {
  hideWaits = waits;
  return () => {
    if (hideWaits === waits) hideWaits = null;
  };
};

const springDone = (id: number | undefined, generation: number): void => {
  if (generation !== motionGeneration) return;
  if (id !== undefined) timingTransitionEnd(id);
  const hide = () => {
    // Opened again meanwhile, it isn't closed any more.
    if (generation === motionGeneration) step({ type: "closed" });
  };
  if (hideWaits?.(hide) !== true) hide();
};

/** A spring the UI thread started came to rest, or was taken over (not `finished`). */
const uiSpringEnded = (serial: number, finished: boolean): void => {
  const spring = uiSpring;
  if (!finished || spring?.serial !== serial) return;
  uiSpring = null;
  if (spring.closes) springDone(spring.timingId, spring.generation);
  else springOpened(spring.timingId, spring.generation);
};

/**
 * Takes the sheet through [event]. The spring is handed to the UI thread
 * first, then the phase's listeners hear of it (they re-render the sheet and
 * the chrome, pause the screens under it): however long they take, the sheet
 * is already moving.
 */
const step = (event: SheetEvent, velocity = 0, uiSerial = 0): SheetStep => {
  const next = stepNowPlayingSheet(phase, event);
  perfMark("nowPlaying.step", event.type);
  const timingId = sheetTimingId;
  if (next.spring !== null) {
    motionGeneration++;
    motionDone = false;
    // WaveCoverView checks the sheet's bounds on every native pre-draw. It
    // uncovers the screen on the first moving frame without a React commit.
    if (next.spring !== "closed") sheetSettled.set(false);
    uiSpring = null;
  }
  const generation = motionGeneration;
  // A spring the UI thread started that JS hasn't followed yet set the UI's copy past this step.
  if (uiStarts.getDirty() === uiFollowed) phaseOnUi.setBlocking(PHASES.indexOf(next.phase));
  // The UI thread started this spring already: its end comes through `uiSpringEnded`.
  if (next.running === true)
    uiSpring = { serial: uiSerial, closes: next.spring === "closed", timingId, generation };
  else
    switch (next.spring) {
      case "rise":
        sheetOffset.set(travel);
        sheetOffset.set(
          withSpring(0, SPRINGS.settle, (finished) => {
            if (finished) scheduleOnRN(springOpened, timingId, generation);
          }),
        );
        break;
      case "open":
        sheetOffset.set(
          carryVelocity(
            withSpring(0, SPRINGS.settle, (finished) => {
              if (finished) scheduleOnRN(springOpened, timingId, generation);
            }),
            velocity,
          ),
        );
        break;
      case "closed":
        sheetOffset.set(
          carryVelocity(
            withSpring(travel, SPRINGS.settle, (finished) => {
              if (finished === true) scheduleOnRN(springDone, timingId, generation);
            }),
            velocity,
            // Past the mini player, the pill would show and hide again.
            true,
          ),
        );
        break;
      case null:
        break;
    }
  if (next.spring !== null) {
    perfMark("nowPlaying.spring", next.spring);
    if (timingId !== undefined) {
      // The sheet's own dispatch: its spring started (#1600).
      timingDispatched();
      timingResponse(timingId);
    }
  }
  // A card opened in Now Playing leaves with it rather than float over the app.
  if ((phase === "open" || phase === "opening") && next.phase === "closing") dismissAllOverlays();
  const opens =
    (phase === "hidden" || phase === "closing") &&
    (next.phase === "opening" || next.phase === "drag");
  phase = next.phase;
  if (next.hidden) sheetSettled.set(false);
  shown.set(phase !== "hidden");
  setTimingSurface(next.phase === "hidden" ? undefined : "Now Playing");
  if (next.spring === "rise" || next.spring === "open")
    requestAnimationFrame(nowPlayingContentCommitted);
  if (opens) for (const listener of openingListeners) listener();
  perfMark("nowPlaying.notified");
  if (next.hidden) {
    linkReveal.hidden();
    for (const listener of hiddenListeners) listener();
    runAfterClose();
  }
  return next;
};

/** A tap that opens the sheet is timed from its touch (the lift). */
const beginOpenTiming = (): number | undefined => {
  if (phase !== "hidden" && phase !== "closing") return undefined;
  sheetTimingId = beginTiming("nowPlayingOpen", "Now Playing");
  contentDrawn = false;
  sheetSettled.set(false);
  return sheetTimingId;
};

/** Opens Now Playing from a tap: the sheet starts rising on the next frame. */
export const openNowPlaying = (): void => {
  beginOpenTiming();
  step({ type: "tap" });
};

/**
 * The press under a UI-thread tap on [surface] heard its lift, stamped [liftedAt] (its event's
 * native timestamp, the clock of `performance.now()`): true when the UI thread already took that
 * touch's tap, and the press does nothing. Core's `pressAfterUiTap` matches them; a screen
 * reader's activation has no touch, so it goes on.
 */
export const pressFollowsUiTap = (surface: UiTapSurface, liftedAt: number): boolean => {
  const record = uiTaps[surface];
  // Read in the reverse of the worklet's writes: a count seen new has its stamp written.
  const taps = record.taps.getDirty();
  const answer = pressAfterUiTap({
    taps,
    taken: uiTapsTaken[surface],
    tappedAt: record.at.getDirty(),
    liftedAt,
  });
  uiTapsTaken[surface] = answer.taken;
  return answer.follows;
};

/** On the UI thread: a tap on [surface] was taken there; its press then does nothing. */
export const noteUiTap = (surface: UiTapSurface): void => {
  "worklet";
  const record = uiTaps[surface];
  record.at.setBlocking(performance.now());
  record.taps.setBlocking(record.taps.getDirty() + 1);
};

/**
 * JS hears what the UI thread did at [atMs] (`performance.now()` there): it started [event]'s
 * spring (`running`), number [serial]. The same step as from JS, which starts nothing. A swipe up
 * from the mini player carries its touch's [revision]: when a long-press menu took that touch
 * meanwhile, which the UI thread's copy of the claim can miss, the sheet falls back instead.
 */
const followUiStart = (
  event: SheetEvent,
  serial: number,
  atMs: number,
  velocity: number,
  revision: number | undefined,
  source: "Back" | "chevron" | undefined,
): void => {
  uiFollowed = Math.max(uiFollowed, serial);
  if (revision !== undefined && !menuTouchOwnership.allows(revision)) {
    step({ type: "refused" });
    return;
  }
  if (event.type === "tap") {
    const id = beginOpenTiming();
    // Its first frame is the first the UI thread began after the spring started (#1600).
    if (id !== undefined) timingUiStarted(id, atMs);
  }
  // A downward release closes from the sheet. A cancelled swipe up from
  // the mini player carries its menu revision and isn't a close interaction.
  if (
    event.type === "close" ||
    (event.type === "release" &&
      event.running === "closed" &&
      revision === undefined &&
      phase === "open")
  )
    beginClose(undefined, source, atMs);
  step(event, velocity, serial);
};

/**
 * On the UI thread: takes its copy of the phase through [event] and starts the spring Core
 * names, as `step` does from JS. Returns that spring and its number, or null for none.
 */
const startOnUi = (
  event: SheetEvent,
  velocity: number,
): { readonly spring: SheetSpring; readonly serial: number } | null => {
  "worklet";
  const next = stepNowPlayingSheet(PHASES[phaseOnUi.getDirty()] ?? "hidden", event);
  phaseOnUi.setBlocking(PHASES.indexOf(next.phase));
  if (next.spring === null) return null;
  const serial = uiStarts.getDirty() + 1;
  uiStarts.setBlocking(serial);
  const ended = (finished?: boolean): void => {
    "worklet";
    scheduleOnRN(uiSpringEnded, serial, finished === true);
  };
  if (next.spring === "rise") {
    sheetOffset.set(sheetHeight.get());
    sheetOffset.set(withSpring(0, SPRINGS.settle, ended));
  } else if (next.spring === "open")
    sheetOffset.set(carryVelocity(withSpring(0, SPRINGS.settle, ended), velocity));
  else
    sheetOffset.set(
      carryVelocity(withSpring(sheetHeight.get(), SPRINGS.settle, ended), velocity, true),
    );
  return { spring: next.spring, serial };
};

/** On the UI thread: [event] starts its spring there, then JS follows (see `followUiStart`). */
const startThenFollow = (
  event: Extract<SheetEvent, { type: "tap" | "close" | "release" }>,
  velocity: number,
  revision?: number,
  source?: "Back" | "chevron",
): void => {
  "worklet";
  const at = performance.now();
  const started = startOnUi(event, velocity);
  if (started !== null)
    scheduleOnRN(
      followUiStart,
      { ...event, running: started.spring },
      started.serial,
      at,
      velocity,
      revision,
      source,
    );
};

/** On the UI thread: the mini player was tapped (Core's `sheetTap`). Opens Now Playing. */
export const tapOpenNowPlayingOnUi = (): void => {
  "worklet";
  noteUiTap("miniPlayer");
  startThenFollow({ type: "tap" }, 0);
};

/** The native player surface owns Back only when closing is the sole action. */
export const backOnUi = (): void => {
  "worklet";
  startThenFollow({ type: "close" }, 0, undefined, "Back");
};

/** On the UI thread: the sheet's close handle was tapped. Closes Now Playing. */
export const tapCloseNowPlayingOnUi = (): void => {
  "worklet";
  noteUiTap("closeHandle");
  startThenFollow({ type: "close" }, 0, undefined, "chevron");
};

/**
 * On the UI thread: a swipe up on the mini player took the touch; the sheet follows the finger.
 * Returns the start's number for `beginNowPlayingDrag`: numbered like a spring's, it keeps the
 * end of an earlier close, which JS may hear only now, from taking the UI thread out of the drag.
 * Null when the sheet refused it, as it opens or is open: the swipe must not move it then, which
 * would stop its spring partway (#3282), and JS has nothing to follow.
 */
export const beginNowPlayingDragOnUi = (): number | null => {
  "worklet";
  startOnUi({ type: "dragBegin" }, 0);
  if (PHASES[phaseOnUi.getDirty()] !== "drag") return null;
  const start = uiStarts.getDirty() + 1;
  uiStarts.setBlocking(start);
  return start;
};

/**
 * On the UI thread: the swipe up let go `translationY` dp from where it started (negative is
 * up), and the sheet springs open or falls back at once. [revision] is the long-press menus'
 * claim on the touch as the swipe began: JS checks it again, as it follows.
 */
export const endNowPlayingDragOnUi = (
  translationY: number,
  velocityY: number,
  revision: number,
): void => {
  "worklet";
  if (PHASES[phaseOnUi.getDirty()] !== "drag") return;
  const height = sheetHeight.get();
  const offset = Math.min(height, Math.max(0, height + translationY));
  const to = settleSheet({ from: "closed", offset, velocity: velocityY, height });
  startThenFollow({ type: "release", to }, velocityY, revision);
};

/** On the UI thread: a drag down on the open sheet let go `offset` dp below open. */
export const releaseNowPlayingOnUi = (offset: number, velocity: number): void => {
  "worklet";
  const to = settleSheet({ from: "open", offset, velocity, height: sheetHeight.get() });
  startThenFollow({ type: "release", to }, velocity);
};

/** Opens the full player and asks its screen state machine to enter edit mode. */
export const openNowPlayingForLayout = (): void => {
  editOnNextOpen = true;
  openNowPlaying();
};

/** The mounted player consumes the Layout edit request once it is visible. */
export const takeNowPlayingLayoutEditRequest = (): boolean => {
  const requested = editOnNextOpen;
  editOnNextOpen = false;
  return requested;
};

/**
 * A swipe up on the mini player has started: the sheet follows the finger. Given the touch's
 * [revision] of the long-press menus' claim, and a menu took that touch before JS heard of the
 * swipe, the sheet the UI thread already moved falls back instead. [start] is the number the
 * UI thread gave the drag.
 */
export const beginNowPlayingDrag = (revision?: number, start = 0): void => {
  uiFollowed = Math.max(uiFollowed, start);
  if (revision !== undefined && !menuTouchOwnership.allows(revision)) step({ type: "refused" });
  else step({ type: "dragBegin" });
};

/**
 * The swipe up ended `translationY` dp from where it started (negative is up):
 * open the sheet or let it fall back.
 */
export const endNowPlayingDrag = (translationY: number, velocityY: number): void => {
  if (phase !== "drag") return;
  const offset = Math.min(travel, Math.max(0, travel + translationY));
  const to = settleSheet({ from: "closed", offset, velocity: velocityY, height: travel });
  step({ type: "release", to }, velocityY);
};

/**
 * Dismisses Now Playing with its spring, then runs any completion work;
 * straight away when it is already out of sight. Links use link-close instead.
 */
export const closeNowPlaying = (then?: () => void, source?: "Back" | "chevron" | "card"): void => {
  if (source === "Back" && then === undefined && isNowPlayingShown()) {
    scheduleOnUI(backOnUi);
    return;
  }
  beginClose(then, source);
  step({ type: "close" });
  if (phase === "hidden") runAfterClose();
};

/** A close's timing, from JS, or from the UI thread's spring started at [uiAtMs]. */
function beginClose(
  then: (() => void) | undefined,
  source: "Back" | "chevron" | "card" | undefined,
  uiAtMs?: number,
): void {
  if (source !== undefined) noteTimingLinkClose(source);
  afterClose = then ?? null;
  if (
    isNowPlayingShown() &&
    then === undefined &&
    !["artistLink", "albumLink", "goToArtist"].includes(activeTiming()?.kind ?? "")
  ) {
    sheetTimingId = beginTiming("nowPlayingClose", "Now Playing closed");
    if (uiAtMs !== undefined) timingUiStarted(sheetTimingId, uiAtMs);
    timingSurfaceCommitted(sheetTimingId, false);
  }
}

/** A link owns its navigation now, independently of the closing spring or later closes. */
export const closeNowPlayingForLink = (navigate: () => void): void => {
  sheetSettled.set(false);
  linkReveal.begin(activeTiming()?.id);
  // The sheet's spring must not end the pushed screen's timing window.
  sheetTimingId = undefined;
  followNowPlayingLink({ step, navigate });
  if (!isNowPlayingShown()) linkReveal.hidden();
};

/**
 * The close a resize sent to the new bottom got there. It ends the step it took over: the UI
 * thread's own, number [serial], or the one JS was at, [generation]; a spring JS started since
 * reports its own end.
 */
const resizedCloseDone = (serial: number, generation: number): void => {
  if (uiSpring?.serial !== serial && generation !== motionGeneration) return;
  uiSpring = null;
  springDone(sheetTimingId, motionGeneration);
};

/**
 * On the UI thread, whose copy of the phase knows of a tap JS hasn't heard of (#3286): the
 * window is [height] now. A sheet out of sight waits just below it, one still closing goes to
 * the new bottom from as far on its way as it was, and any other stays.
 */
const resizeOnUi = (height: number, generation: number): void => {
  "worklet";
  const before = sheetHeight.get();
  sheetHeight.set(height);
  sheetTouchEdge.set(height * TOUCHED_TO);
  const now = PHASES[phaseOnUi.getDirty()];
  if (now === "hidden") sheetOffset.set(height);
  if (now !== "closing") return;
  const serial = uiStarts.getDirty();
  if (before > 0) sheetOffset.set((sheetOffset.get() * height) / before);
  sheetOffset.set(
    carryVelocity(
      withSpring(height, SPRINGS.settle, (finished) => {
        "worklet";
        if (finished === true) scheduleOnRN(resizedCloseDone, serial, generation);
      }),
      0,
      true,
    ),
  );
};

/** The window changed size (see `resizeOnUi`). */
export const resizeNowPlaying = (height: number): void => {
  if (height === travel) return;
  travel = height;
  scheduleOnUI(resizeOnUi, height, motionGeneration);
};
