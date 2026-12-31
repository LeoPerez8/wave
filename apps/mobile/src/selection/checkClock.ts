import { MOTION_MS } from "@wave/core";
import { makeMutable, withTiming } from "react-native-reanimated";

import { CELL, grid } from "@/catalog/grid";
import { motionDuration } from "@/motion/motionDuration";

/** The room between a row's check and what it leads. */
const CHECK_GAP = CELL * 1.5;
/** What a row's check takes, its gap included. */
export const CHECK_ROOM = grid.stateCell + CHECK_GAP;

/**
 * How shown every check is, and how far aside every row's content stands for it: two values for the
 * whole app, so all the rows of a list move as one and none keeps a value or a clock of its own.
 */
export const checkSeen = makeMutable(0);
export const rowAside = makeMutable(0);

/** Ease-in-out: the same path forth and back, so turning round halfway retraces it. */
const eased = (at: number): number => {
  "worklet";
  return at < 0.5 ? 2 * at * at : 1 - 2 * (1 - at) * (1 - at);
};

/** The move under way, by when it began: read without asking the UI thread. */
let move: { from: number; to: number; began: number; ms: number; end: Timer } | null = null;
type Timer = ReturnType<typeof setTimeout>;
const landings = new Set<() => void>();

const start = (to: number): void => {
  let from = 1 - to;
  if (move === null) {
    checkSeen.set(from);
    rowAside.set(from * CHECK_ROOM);
  } else {
    clearTimeout(move.end);
    const passed = move.ms === 0 ? 1 : Math.min(1, (Date.now() - move.began) / move.ms);
    from = move.from + (move.to - move.from) * passed;
  }
  const ms = motionDuration(MOTION_MS.artworkSwap) * Math.abs(to - from);
  const easing = (passed: number): number => {
    "worklet";
    if (from === to) return 1;
    return (eased(from + (to - from) * passed) - eased(from)) / (eased(to) - eased(from));
  };
  checkSeen.set(withTiming(to, { duration: ms, easing }));
  rowAside.set(withTiming(to * CHECK_ROOM, { duration: ms, easing }));
  const end = setTimeout(() => {
    move = null;
    const landed = [...landings];
    landings.clear();
    for (const land of landed) land();
  }, ms);
  move = { from, to, began: Date.now(), ms, end };
};

/**
 * Joins a check to the move into selection ([entering]) or out of it: the first one starts it, the
 * others go along, and all of them [land] in the same call. Turned round halfway, it goes back from
 * where it is.
 */
export const followChecks = (entering: boolean, land: () => void): (() => void) => {
  landings.add(land);
  const to = entering ? 1 : 0;
  if (move?.to !== to) start(to);
  return () => void landings.delete(land);
};
