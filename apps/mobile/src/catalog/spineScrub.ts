import { makeExternalStore } from "@wave/client/externalStore";

/** A finger this long on one place rests there, and has the list go to it. */
const REST_MS = 120;
/** Covers wait this long after a jump, for its rows to be on screen. */
const COVERS_MS = 32;
/** Ticks closer than this are JavaScript catching up, not the finger. */
const TICK_MS = 24;

/** Brings the list to a place, and says when it is there. */
type Go = (landed: () => void) => void;

/** Whether a list is jumping: the rows it lands on load no covers until they are on screen. */
export const listPassing = makeExternalStore(false);

/**
 * The list's side of a finger on its index. The index itself follows the finger on the UI thread;
 * while the finger moves, only that moves. The list goes to the place it rests on, or lifts from,
 * so a place passed over costs nothing: no read, no row, no cover (#3358).
 */
export const makeSpineScrub = (tick: () => void) => {
  let wanted: Go | undefined;
  let rest: ReturnType<typeof setTimeout> | undefined;
  let covers: ReturnType<typeof setTimeout> | undefined;
  /** Counts the jumps: one that another has overtaken has nothing to say. */
  let jump = 0;
  let ticked = 0;
  const land = () => {
    const go = wanted;
    if (go === undefined) return;
    wanted = undefined;
    clearTimeout(rest);
    clearTimeout(covers);
    const mine = ++jump;
    listPassing.set(true);
    go(() => {
      if (mine === jump) covers = setTimeout(() => listPassing.set(false), COVERS_MS);
    });
  };
  return {
    /** The finger is on another place, which [go] brings the list to. */
    hear: (go: Go) => {
      const now = Date.now();
      if (now - ticked >= TICK_MS) {
        ticked = now;
        tick();
      }
      wanted = go;
      clearTimeout(rest);
      rest = setTimeout(land, REST_MS);
    },
    /** The finger lifted: the list goes at once to the place it left, if it isn't on its way there. */
    lift: land,
    stop: () => {
      jump++;
      wanted = undefined;
      clearTimeout(rest);
      clearTimeout(covers);
      listPassing.set(false);
    },
  };
};
