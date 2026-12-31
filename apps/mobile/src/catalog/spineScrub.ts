import { makeExternalStore } from "@wave/client/externalStore";

/** The bubble is on screen before the list's first jump takes the threads. */
const FIRST_MS = 32;
/** A finger this long on one place has the list go there. */
const REST_MS = 80;
/** While it keeps moving, the list follows it this seldom: each jump draws a screen of rows. */
const EVERY_MS = 250;
/** Covers wait this long for the rows a lifted finger left the list on to be on screen. */
const LANDED_MS = 32;
/** A list still this long after a jump loads its covers, though the finger is down. */
const COVERS_MS = 160;
/** Ticks closer than this are JavaScript catching up, not the finger. */
const TICK_MS = 24;

/** Whether a list is jumping under a finger: the rows it only passes load no covers. */
export const listPassing = makeExternalStore(false);

/**
 * The list's side of a finger on its index. The index itself follows the finger on the UI thread;
 * the list only ever goes to the newest place, at a pace it can draw at, and to the last one as
 * the finger lifts. Nothing is queued: a place the finger has left is forgotten.
 */
export const makeSpineScrub = (tick: () => void) => {
  let wanted: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let jumped: number | undefined;
  let ticked = 0;
  const jump = () => {
    const go = wanted;
    wanted = undefined;
    go?.();
    // From its end, so a slow list gets as long a pause.
    jumped = Date.now();
  };
  const land = (coversAfter = COVERS_MS) => {
    listPassing.set(true);
    jump();
    timer = setTimeout(() => listPassing.set(false), coversAfter);
  };
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
    jumped = undefined;
    wanted = undefined;
    listPassing.set(false);
  };
  return {
    /** The finger is on another place, which [go] brings the list to. */
    hear: (go: () => void) => {
      const now = Date.now();
      if (now - ticked >= TICK_MS) {
        ticked = now;
        tick();
      }
      wanted = go;
      jumped ??= now + FIRST_MS - EVERY_MS;
      clearTimeout(timer);
      timer = setTimeout(() => land(), Math.min(REST_MS, Math.max(0, jumped + EVERY_MS - now)));
    },
    /** The finger lifted: the list goes at once to the place it left, if it isn't there. */
    lift: () => {
      if (wanted === undefined) return stop();
      clearTimeout(timer);
      land(LANDED_MS);
      jumped = undefined;
    },
    stop,
  };
};
