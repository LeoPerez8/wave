import { makeExternalStore } from "@wave/client/externalStore";

import { appLog } from "@/log/appLog";
import type { ListPicture } from "@/motion/listPicture";
import type { OrderTurn } from "@/motion/useCoveredOrder";

/** The longest a tap on shuffle holds the list before its order comes, in ms. */
const LONGEST = 2000;
/** The longest a turn holds it, should its order never be drawn, in ms. */
const LONGEST_TURN = 5000;

/**
 * Holds the Queue's list still from the tap on shuffle until the new order shows (#3358), under a
 * picture of itself: a fling would run past the rows drawn while the order is worked out, and a tap
 * would act on a row on its way out. The tap holds it by `ask`, and the turn that answers it by
 * `turn`. Each has a time limit, so the list is given back for certain.
 */
export const makeQueueHold = () => {
  const held = makeExternalStore(false);
  let stop = () => {};
  let picture: ListPicture = {
    cover: () => Promise.resolve(false),
    fade: () => Promise.resolve(),
    drop: () => {},
  };
  /** The turn under way; 0 between them. */
  let turning = 0;
  let turns = 0;
  /** Whether a tap still waits for its turn. */
  let asked = false;
  let askLimit: ReturnType<typeof setTimeout> | undefined;
  let turnLimit: ReturnType<typeof setTimeout> | undefined;
  /** When the tap or, without one, the turn came, and the picture stood, for the app log. */
  let began: number | null = null;
  let stood = 0;

  const hold = async () => {
    held.set(true);
    if (began === null) {
      began = performance.now();
      stood = 0;
    }
    const since = began;
    stop();
    const covered = await picture.cover();
    if (covered && stood === 0 && since === began) stood = performance.now() - since;
  };
  const release = () => {
    held.set(false);
    began = null;
  };
  const answered = () => {
    asked = false;
    clearTimeout(askLimit);
  };
  /** A tap that brought no turn: what is under the picture is what it shows. */
  const unanswered = () => {
    const waited = asked;
    answered();
    if (!waited || turning !== 0) return;
    release();
    void picture.fade();
  };
  const over = (turn: number) => {
    if (turn !== turning) return;
    turning = 0;
    clearTimeout(turnLimit);
    if (!asked) release();
  };

  const turn: OrderTurn = {
    take: () => {
      const mine = ++turns;
      turning = mine;
      answered();
      clearTimeout(turnLimit);
      turnLimit = setTimeout(() => {
        void picture.fade();
        over(mine);
      }, LONGEST_TURN);
      // Again, though a tap may have done it: the finger can have flung the list meanwhile.
      return hold();
    },
    give: async () => {
      const mine = turning;
      const drawn = performance.now();
      const since = began ?? drawn;
      const pictured = stood === 0 ? "no picture" : `picture ${Math.round(stood)} ms`;
      await picture.fade();
      if (mine !== turning) return;
      appLog(
        "info",
        "WaveTiming",
        `queue order: ${pictured}, rows ${Math.round(drawn - since)} ms, ` +
          `faded ${Math.round(performance.now() - since)} ms after the tap`,
      );
      over(mine);
    },
    drop: () => {
      turning = 0;
      answered();
      clearTimeout(turnLimit);
      if (!held.get()) return;
      release();
      picture.drop();
    },
  };
  return {
    held,
    turn,
    drop: turn.drop,
    /** What shuffle was [on] asked for, as `askedShuffle` says it; null once that is done. */
    ask: (on: boolean | null) => {
      if (on === null) return unanswered();
      asked = true;
      began = null;
      clearTimeout(askLimit);
      askLimit = setTimeout(unanswered, LONGEST);
      void hold();
    },
    /** Sets what stops the list where it is ([run]) and what covers it ([cover]). */
    holds: (run: () => void, cover: ListPicture) => {
      stop = run;
      picture = cover;
      return () => {
        stop = () => {};
      };
    },
  };
};

export type QueueHold = ReturnType<typeof makeQueueHold>;
