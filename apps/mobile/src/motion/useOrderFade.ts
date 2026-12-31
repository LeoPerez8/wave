import { MOTION_MS } from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  useSharedValue,
  withTiming,
  type ExitAnimationsValues,
  type LayoutAnimation,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { layoutDuration, timingConfig } from "./motionDuration";
import type { OrderInSight } from "./OrderRow";

/** What ends a row's key in the list in every other order it takes. */
const TURNED = "~";

/** When a turn is over, in ms from its rows' change, should the phone never say it has faded. */
const FORGOTTEN = 2000;
/** How long after its fade a turn is over, in ms: each row's own has ended by then. */
const SETTLES = 50;
/** The frames a change to the rows is given to be mounted and drawn. */
const DRAWN = 2;
/** How much of the new order shows once it is what the eye reads, and a tap means. */
const READ = 0.5;

const still = (): LayoutAnimation => {
  "worklet";
  return { initialValues: {}, animations: {} };
};

/**
 * A row's opacity read from the turn's clock, frame by frame, so what leaves and what comes can
 * never be out of step, however late Android mounts either. It only goes one way.
 */
const follow = (clock: SharedValue<number>, leaves: boolean): number => {
  "worklet";
  const read = () => (leaves ? 1 - clock.get() : clock.get());
  const animation = {
    current: read(),
    onStart: () => {},
    onFrame: (row: { current: number }) => {
      row.current = leaves ? Math.min(row.current, read()) : Math.max(row.current, read());
      return row.current === (leaves ? 0 : 1);
    },
  };
  // What `withTiming` gives too: an animation where its value goes.
  return animation as unknown as number;
};

type OrderFade = {
  /** Whether the list [moves]; any other shows the order at once. */
  readonly moves: boolean;
  /** The key of a row the list keeps in its place through the reorder, which stays whole there. */
  readonly stays?: (() => string | undefined) | undefined;
  /** Runs what it is given once no finger is down on a row, whose tap its change would lose. */
  readonly whenLifted?: ((run: () => void) => void) | undefined;
};

/**
 * A list as it takes another order: the rows in sight stay whole while the new order is laid out,
 * then fade out as the ones in their place fade in (#3358). A row of the new order is another row
 * to the list, by its [listKey], so each old one leaves by [leave] where it stands and each new one
 * comes by [enter]; the phone runs both, with nothing drawn again. Both read one clock, which
 * starts once the new rows are mounted. Give both to an `OrderRow` with [inSight], which keeps the
 * new rows unseen and untouched until they show.
 *
 * [orders] counts the reorders; any other change of [rows] shows at once. One that comes during a
 * turn waits for its end.
 *
 * From before the change until the new order is half in, no row takes a touch (`OrderRow`), and
 * [inSight]'s `turning` says so.
 */
export function useOrderFade<Rows>(
  rows: Rows,
  orders: number,
  { moves, stays, whenLifted }: OrderFade,
) {
  // Read by the transitions on the UI thread, and set there before the new order is drawn.
  const turning = useSharedValue(false);
  const turnOf = useSharedValue(orders);
  /** How much of the new order's rows shows, and how little of the last one's. */
  const coming = useSharedValue(1);
  const [seen] = useState(() => makeExternalStore(orders));
  const [givesWay] = useState(() => makeExternalStore(false));
  const [shown, setShown] = useState<{
    rows: Rows;
    orders: number;
    kept: { key: string; order: number } | undefined;
    /** The last reorder that turned the rows; 0 before any, and after one that showed at once. */
    turned: number;
  }>({ rows, orders, kept: undefined, turned: 0 });
  /** The last reorder the transitions are ready for, and the row that stays through it. */
  const [ready, setReady] = useState<{ orders: number; stays: string | undefined }>({
    orders,
    stays: undefined,
  });
  const waits = moves && shown.orders !== orders && ready.orders !== orders;
  let { kept, turned } = shown;
  if (!waits && (shown.rows !== rows || shown.orders !== orders)) {
    if (shown.orders !== orders) {
      turned = moves ? orders : 0;
      kept =
        moves && ready.stays !== undefined
          ? { key: ready.stays, order: kept?.key === ready.stays ? kept.order : shown.orders % 2 }
          : undefined;
    }
    setShown({ rows, orders, kept, turned });
  }

  /** The turn under way, and what begins the one waiting for its end. */
  const running = useRef<number | null>(null);
  const next = useRef<(() => void) | null>(null);
  /** What waits for the rows to be whole, with no turn under way. */
  const after = useRef<(() => void) | null>(null);
  const settle = useCallback(
    (turn: number) => {
      if (turn !== running.current) return;
      scheduleOnUI(() => {
        "worklet";
        turning.set(false);
        coming.set(1);
      });
      seen.set(turn);
      givesWay.set(false);
      running.current = null;
      const begin = next.current;
      next.current = null;
      begin?.();
      if (running.current !== null) return;
      const run = after.current;
      after.current = null;
      run?.();
    },
    [turning, coming, seen, givesWay],
  );
  /**
   * Runs [run] now, or once the turn under way and any after it are over: the last given only. The
   * rows that leave stand where the list was, and the new ones are unseen, so a list that jumps
   * during a turn shows nothing (#3358).
   */
  const whenSettled = useCallback((run: () => void) => {
    if (running.current === null) run();
    else after.current = run;
  }, []);
  const read = useCallback(
    (turn: number) => {
      if (turn === running.current) givesWay.set(false);
    },
    [givesWay],
  );
  const settleSoon = useCallback(
    (turn: number) => void setTimeout(settle, SETTLES, turn),
    [settle],
  );

  // Before the swap: the transitions are ready for it on the UI thread.
  useLayoutEffect(() => {
    if (!waits) return;
    const swap = () => {
      if (running.current !== orders) return;
      // Another order came meanwhile: that one is shown, once.
      const instead = next.current;
      if (instead) {
        next.current = null;
        return instead();
      }
      setReady({ orders, stays: stays?.() });
    };
    const lifted = () => (whenLifted === undefined ? swap() : whenLifted(swap));
    const untouched = whenLifted === undefined ? 0 : DRAWN;
    const begin = () => {
      running.current = orders;
      givesWay.set(true);
      scheduleOnUI(() => {
        "worklet";
        turnOf.set(orders);
        turning.set(true);
        coming.set(0);
        let frames = 0;
        // Android has by then taken the touches from the old rows, and JS heard those before.
        const go = () => {
          if (frames++ < untouched) requestAnimationFrame(go);
          else scheduleOnRN(lifted);
        };
        go();
      });
    };
    if (running.current === null) begin();
    else next.current = begin;
    return () => {
      next.current = null;
    };
  }, [waits, orders, stays, whenLifted, givesWay, turning, turnOf, coming]);

  // After it: the fade starts once Android has the rows. The commit is handed to
  // Android as this task ends, so what the next one sends it comes after the rows.
  useLayoutEffect(() => {
    if (turned === 0 || running.current !== turned) return;
    requestAnimationFrame(() =>
      scheduleOnUI(() => {
        "worklet";
        let frames = 0;
        const look = () => {
          if (!turning.get() || turnOf.get() !== turned) return;
          frames++;
          if (frames < DRAWN) {
            requestAnimationFrame(look);
            return;
          }
          coming.set(
            withTiming(1, timingConfig(layoutDuration(MOTION_MS.tabSwitch)), (finished) => {
              "worklet";
              if (finished) scheduleOnRN(settleSoon, turned);
            }),
          );
          requestAnimationFrame(half);
        };
        const half = () => {
          if (!turning.get() || turnOf.get() !== turned) return;
          if (coming.get() < READ) requestAnimationFrame(half);
          else scheduleOnRN(read, turned);
        };
        requestAnimationFrame(look);
      }),
    );
    const late = setTimeout(settle, FORGOTTEN, turned);
    return () => clearTimeout(late);
  }, [turned, settle, settleSoon, read, turning, turnOf, coming]);

  // Out of sight, a turn is over at once.
  useLayoutEffect(
    () => () => {
      next.current = null;
      if (running.current !== null) settle(running.current);
    },
    [moves, settle],
  );

  const enter = useCallback((): LayoutAnimation => {
    "worklet";
    // A row that scrolls into the last order while the next one is laid out is simply there.
    if (!turning.get() || turnOf.get() !== turned) return still();
    return {
      initialValues: { opacity: coming.get() },
      animations: { opacity: follow(coming, false) },
    };
  }, [turning, turnOf, turned, coming]);
  const leave = useCallback(
    (_frame?: ExitAnimationsValues): LayoutAnimation => {
      "worklet";
      if (!turning.get()) return still();
      if (turnOf.get() !== turned)
        return {
          initialValues: { opacity: 1 - coming.get() },
          animations: { opacity: follow(coming, true) },
        };
      // One removed as it comes in goes from what it shows.
      return {
        initialValues: { opacity: coming.get() },
        animations: {
          opacity: withTiming(0, timingConfig(layoutDuration(MOTION_MS.tabSwitch))),
        },
      };
    },
    [turning, turnOf, turned, coming],
  );

  const inSight = useMemo<OrderInSight>(
    () => ({ order: turned, seen, turning: givesWay }),
    [turned, seen, givesWay],
  );
  const order = (waits ? shown.orders : orders) % 2;
  const keptKey = kept?.key;
  const keptOrder = kept?.order;
  // Two keys a row at most, so what the list keeps by key doesn't grow with each reorder.
  const listKey = useCallback(
    (key: string): string =>
      (key === keptKey ? keptOrder : order) === 0 ? key : `${key}${TURNED}`,
    [order, keptKey, keptOrder],
  );
  return {
    ...(waits ? { rows: shown.rows, orders: shown.orders } : { rows, orders }),
    enter,
    leave,
    inSight,
    listKey,
    whenSettled,
  };
}
