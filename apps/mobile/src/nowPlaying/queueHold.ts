import { makeExternalStore } from "@wave/client/externalStore";

import type { TurnHold } from "@/motion/useOrderFade";

/** The longest a tap on shuffle holds the list before its order comes, in ms. */
const LONGEST = 2000;

/**
 * Holds the Queue's list still from the tap on shuffle until the new order shows (#3358): a fling
 * would run past the rows drawn while the order is worked out, and a tap would act on a row on its
 * way out. The tap holds it by `ask`, and the turn that answers it by `turn`, which ends for
 * certain (`useOrderFade`). Before that turn nothing holds it for longer than `LONGEST`.
 */
export const makeQueueHold = () => {
  const held = makeExternalStore(false);
  let stop = () => {};
  let turning = false;
  /** Whether a tap still waits for its turn. */
  let asked = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hold = () => {
    held.set(true);
    stop();
  };
  const answered = () => {
    asked = false;
    clearTimeout(timer);
    if (!turning) held.set(false);
  };
  const turn: TurnHold = {
    take: () => {
      turning = true;
      answered();
      // Again, though a tap may have done it: the finger can have flung the list meanwhile.
      hold();
    },
    give: () => {
      turning = false;
      if (!asked) held.set(false);
    },
  };
  return {
    held,
    turn,
    /** What shuffle was [on] asked for, as `askedShuffle` says it; null once that is done. */
    ask: (on: boolean | null) => {
      if (on === null) return answered();
      asked = true;
      clearTimeout(timer);
      timer = setTimeout(answered, LONGEST);
      hold();
    },
    /** Sets what stops the list where it is. */
    stopsBy: (run: () => void) => {
      stop = run;
      return () => {
        stop = () => {};
      };
    },
  };
};

export type QueueHold = ReturnType<typeof makeQueueHold>;
