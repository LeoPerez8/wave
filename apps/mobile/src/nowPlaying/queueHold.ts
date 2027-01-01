import { makeExternalStore } from "@wave/client/externalStore";
import { MOTION_MS } from "@wave/core";

import { appLog } from "@/log/appLog";
import type { ListPicture } from "@/motion/listPicture";
import type { OrderTurn } from "@/motion/useCoveredOrder";

/** The longest a tap on shuffle holds the list before its order comes, in ms. */
const LONGEST = 2000;
/** The longest a turn holds it, should its order never be drawn, in ms. */
const LONGEST_TURN = 5000;
/** How far into the picture's fade the new rows show more than the old, in ms: `ListPictureFade`. */
const HALF_GONE = 33 + MOTION_MS.tabSwitch / 2;

/** The row the eye reads [y] down the list; null where there is none. */
type RowAt<Row> = (y: number) => Row | null;

/**
 * Holds the Queue's list still while it changes under a picture of itself (#3358): a fling would run
 * past the rows drawn. A tap meanwhile acts on the row the eye reads (`rowAt`), which may be only in
 * the picture. The tap on shuffle holds it by
 * `ask`, while the order is worked out, and the turn that brings a change by `turn`. A shuffle's rows
 * are all others, so it lasts until the picture has gone; after any other change until
 * the new rows show more than the old. Each has a time limit, so the list is given back for certain.
 */
export const makeQueueHold = <Row>() => {
  const held = makeExternalStore(false);
  let stop = () => {};
  let plainly = () => false;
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
  /** Whether the turn under way answers one. */
  let shuffled = false;
  let askLimit: ReturnType<typeof setTimeout> | undefined;
  let turnLimit: ReturnType<typeof setTimeout> | undefined;
  /** When the tap or, without one, the turn came, and the picture stood, for the app log. */
  let began: number | null = null;
  let stood = 0;
  /** Whether that one's picture fades by now: the next change has a time of its own. */
  let given = false;
  let look = (): RowAt<Row> => () => null;
  /** The rows in the picture, from when it stands until it is half gone; null: the list's own. */
  let pictured: RowAt<Row> | null = null;
  /** Runs while a picture fades and still shows more than what is under it. */
  let half: ReturnType<typeof setTimeout> | undefined;
  const uncovered = () => {
    clearTimeout(half);
    half = undefined;
    pictured = null;
  };

  const hold = async () => {
    held.set(true);
    if (began === null || given) {
      began = performance.now();
      stood = 0;
      given = false;
    }
    const since = began;
    stop();
    const covered = await picture.cover();
    // Over meanwhile, by a Queue put away or a tap that brought no order.
    if (since !== began) return;
    // One that stood already keeps its rows: the list may have others by now.
    if (!covered || half !== undefined) uncovered();
    if (covered) pictured ??= look();
    if (covered && stood === 0) stood = performance.now() - since;
  };
  const release = () => {
    uncovered();
    held.set(false);
    shuffled = false;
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
      shuffled ||= asked;
      answered();
      clearTimeout(turnLimit);
      turnLimit = setTimeout(() => {
        void picture.fade();
        over(mine);
      }, LONGEST_TURN);
      if (began === null && plainly()) return Promise.resolve();
      // Again, though a tap may have done it: the finger can have flung the list meanwhile.
      return hold();
    },
    give: async () => {
      const mine = turning;
      if (began === null) return over(mine);
      const drawn = performance.now();
      const since = began;
      const pictured = stood === 0 ? "no picture" : `picture ${Math.round(stood)} ms`;
      given = true;
      const fades = picture.fade();
      clearTimeout(half);
      const fading = setTimeout(() => {
        uncovered();
        if (mine === turning && !shuffled && !asked) held.set(false);
      }, HALF_GONE);
      half = fading;
      await fades;
      if (half === fading) uncovered();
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
      if (began === null) return;
      release();
      picture.drop();
    },
  };
  return {
    held,
    turn,
    drop: turn.drop,
    /** The row the eye reads [y] down the list. */
    rowAt: (y: number) => (pictured ?? look())(y),
    /** Whether the list's own rows may be others than the eye reads. */
    covers: () => pictured !== null,
    /** What shuffle was [on] asked for, as `askedShuffle` says it; null once that is done. */
    ask: (on: boolean | null) => {
      if (on === null) return unanswered();
      asked = true;
      began = null;
      clearTimeout(askLimit);
      askLimit = setTimeout(unanswered, LONGEST);
      void hold();
    },
    /**
     * Sets what stops the list where it is ([run]), what covers it ([cover]), when a change is
     * to show as it comes, with neither ([bare]), and what tells its rows as they are now ([rows]).
     */
    holds: (run: () => void, cover: ListPicture, bare: () => boolean, rows: () => RowAt<Row>) => {
      look = rows;
      stop = run;
      picture = cover;
      plainly = bare;
      return () => {
        stop = () => {};
        plainly = () => false;
      };
    },
  };
};

export type QueueHold<Row> = ReturnType<typeof makeQueueHold<Row>>;
