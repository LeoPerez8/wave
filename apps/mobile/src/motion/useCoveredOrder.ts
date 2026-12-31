import { useLayoutEffect, useRef, useState } from "react";
import { useSharedValue } from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

/** What covers a list while it takes another order, by a picture of it (`listPicture`). */
export type OrderTurn = {
  /** Covers it as it is, answering once that is done, or can't be. */
  readonly take: () => Promise<void>;
  /** The new order is on its way to the screen under the picture, which fades; answers after. */
  readonly give: () => Promise<void>;
  /** Uncovers it at once. */
  readonly drop: () => void;
};

/**
 * A list that takes another order under a picture of itself (#3358). The old rows stay on screen in
 * the picture, whole, however long the new order takes to be laid out and mounted and the list to
 * jump; then the picture fades. Nothing of the list has to be timed with anything else in it.
 * [orders] counts the reorders; any other change of [rows] shows at once, and so does a reorder
 * while the list doesn't [moves].
 */
export function useCoveredOrder<Rows>(
  rows: Rows,
  orders: number,
  { moves, turn }: { readonly moves: boolean; readonly turn: OrderTurn },
) {
  /** Read by the rows' own transitions on the UI thread: none runs under the picture. */
  const turning = useSharedValue(false);
  const [shown, setShown] = useState({ rows, orders, turned: 0 });
  /** The last reorder the list was covered for. */
  const [covered, setCovered] = useState(orders);
  const waits = moves && shown.orders !== orders && covered !== orders;
  let { turned } = shown;
  if (!waits && (shown.rows !== rows || shown.orders !== orders)) {
    if (shown.orders !== orders) turned = moves ? orders : 0;
    setShown({ rows, orders, turned });
  }

  /** The reorder under way that is to uncover the list; 0 once another waits to be covered. */
  const last = useRef(0);
  useLayoutEffect(() => {
    if (!waits) return;
    // The one before may still be about to: this one's rows and jump would come under a picture
    // half gone.
    last.current = 0;
    let live = true;
    const swap = () => {
      if (live) setCovered(orders);
    };
    void turn.take().then(() =>
      scheduleOnUI(() => {
        "worklet";
        turning.set(true);
        scheduleOnRN(swap);
      }),
    );
    return () => {
      live = false;
    };
  }, [waits, orders, turn, turning]);

  useLayoutEffect(() => {
    if (turned === 0) return;
    last.current = turned;
    // The commit, and the jump the list asks for in it, are handed to Android as this task ends: a
    // later one's call comes after them on its main thread.
    requestAnimationFrame(() => {
      if (last.current !== turned) return;
      void turn.give().then(() => {
        if (last.current !== turned) return;
        scheduleOnUI(() => {
          "worklet";
          turning.set(false);
        });
      });
    });
  }, [turned, turn, turning]);

  // Out of sight, a turn is over at once.
  useLayoutEffect(
    () => () => {
      last.current = 0;
      turn.drop();
      scheduleOnUI(() => {
        "worklet";
        turning.set(false);
      });
    },
    [moves, turn, turning],
  );

  return { ...(waits ? { rows: shown.rows, orders: shown.orders } : { rows, orders }), turning };
}
