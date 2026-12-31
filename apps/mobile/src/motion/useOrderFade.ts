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
/** The frames the new rows are given to be mounted and drawn before they show. */
const DRAWN = 2;
/** The most frames a list waits for Android to say that it has scrolled. */
const SCROLLED = 30;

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

/** What keeps a list from being scrolled or tapped while it turns. */
export type TurnHold = { readonly take: () => void; readonly give: () => void };

type OrderFade = {
  /** Whether the list [moves]; any other shows the order at once. */
  readonly moves: boolean;
  /** How far the list is about to scroll as it takes the order, in dp. */
  readonly jump?: SharedValue<number> | undefined;
  /** Taken as a turn begins, and always given back when it is over. */
  readonly hold?: TurnHold | undefined;
  /** The key of a row the list keeps in its place through the reorder, which stays whole there. */
  readonly stays?: (() => string | undefined) | undefined;
};

/**
 * A list as it takes another order: the rows in sight stay whole while the new order is laid out,
 * then fade out as the ones in their place fade in (#3358). A row of the new order is another row
 * to the list, by its [listKey], so each old one leaves by [leave] where it stands and each new one
 * comes by [enter]; the phone runs both, with nothing drawn again. Both read one clock, which
 * starts once the new rows are mounted. Give both to an `OrderRow` with [inSight], which keeps the
 * new rows unseen and untouched until they show.
 *
 * A list that has to [jump] fades out and in as one view instead, by [whole], and swaps and scrolls
 * in between: rows come by a commit and a scroll by a command, and Android can draw a frame between
 * the two, with no rows or with both orders in it.
 *
 * [orders] counts the reorders; any other change of [rows] shows at once. One that comes during a
 * turn waits for its end.
 */
export function useOrderFade<Rows>(
  rows: Rows,
  orders: number,
  { moves, jump, hold, stays }: OrderFade,
) {
  // Read by the transitions on the UI thread, and set there before the new order is drawn.
  const turning = useSharedValue(false);
  const turnOf = useSharedValue(orders);
  /** Whether this turn fades the list as one view. */
  const veiled = useSharedValue(false);
  /** How much of the new order's rows shows, and how little of the last one's. */
  const coming = useSharedValue(1);
  /** How much of the list as one view shows. */
  const whole = useSharedValue(1);
  const [seen] = useState(() => makeExternalStore(orders));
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
  const settle = useCallback(
    (turn: number) => {
      if (turn !== running.current) return;
      scheduleOnUI(() => {
        "worklet";
        turning.set(false);
        coming.set(1);
        whole.set(1);
      });
      seen.set(turn);
      running.current = null;
      const begin = next.current;
      next.current = null;
      if (begin) begin();
      else hold?.give();
    },
    [turning, coming, whole, seen, hold],
  );
  const settleSoon = useCallback(
    (turn: number) => void setTimeout(settle, SETTLES, turn),
    [settle],
  );

  // Before the swap: the list is held, and one that has to scroll fades out first.
  useLayoutEffect(() => {
    if (!waits) return;
    const swap = (unseen: boolean) => {
      if (running.current !== orders) return;
      // Another order came meanwhile: that one is shown, once.
      const instead = next.current;
      if (instead) {
        next.current = null;
        return instead();
      }
      if (unseen) seen.set(orders);
      setReady({ orders, stays: stays?.() });
    };
    const begin = () => {
      running.current = orders;
      hold?.take();
      scheduleOnUI(() => {
        "worklet";
        const jumps = Math.abs(jump?.get() ?? 0) >= 1;
        turnOf.set(orders);
        veiled.set(jumps);
        turning.set(true);
        if (!jumps) {
          coming.set(0);
          scheduleOnRN(swap, false);
          return;
        }
        whole.set(
          withTiming(0, timingConfig(layoutDuration(MOTION_MS.tabSwitch / 2)), () => {
            "worklet";
            scheduleOnRN(swap, true);
          }),
        );
      });
    };
    if (running.current === null) begin();
    else next.current = begin;
    return () => {
      next.current = null;
    };
  }, [waits, orders, stays, jump, hold, seen, turning, turnOf, veiled, coming, whole]);

  // After it: the fade starts once Android has the rows and the scroll. The commit is handed to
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
          const scrolled = !veiled.get() || Math.abs(jump?.get() ?? 0) < 1;
          if (frames < DRAWN || (!scrolled && frames < SCROLLED)) {
            requestAnimationFrame(look);
            return;
          }
          (veiled.get() ? whole : coming).set(
            withTiming(1, timingConfig(layoutDuration(MOTION_MS.tabSwitch)), (finished) => {
              "worklet";
              if (finished) scheduleOnRN(settleSoon, turned);
            }),
          );
        };
        requestAnimationFrame(look);
      }),
    );
    const late = setTimeout(settle, FORGOTTEN, turned);
    return () => clearTimeout(late);
  }, [turned, jump, settle, settleSoon, turning, turnOf, veiled, coming, whole]);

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
    if (!turning.get() || veiled.get() || turnOf.get() !== turned) return still();
    return {
      initialValues: { opacity: coming.get() },
      animations: { opacity: follow(coming, false) },
    };
  }, [turning, veiled, turnOf, turned, coming]);
  const leave = useCallback(
    (_frame?: ExitAnimationsValues): LayoutAnimation => {
      "worklet";
      if (!turning.get() || veiled.get()) return still();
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
    [turning, veiled, turnOf, turned, coming],
  );

  const inSight = useMemo<OrderInSight>(() => ({ order: turned, seen }), [turned, seen]);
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
    turning,
    whole,
    enter,
    leave,
    inSight,
    listKey,
  };
}
