import { MOTION_MS } from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  useSharedValue,
  withDelay,
  withTiming,
  type ExitAnimationsValues,
  type LayoutAnimation,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { layoutDuration, timingConfig } from "./motionDuration";
import { leaveContent } from "./MotionSlot";
import type { OrderInSight } from "./OrderRow";

/** What ends a row's key in the list in every other order it takes. */
const TURNED = "~";

/** When a turn counts as over, in ms, should the phone never draw a row of it. */
const FORGOTTEN = 1000;

const still = (): LayoutAnimation => {
  "worklet";
  return { initialValues: {}, animations: {} };
};

type OrderFade = {
  /** Whether the list [moves]; any other shows the order at once. */
  readonly moves: boolean;
  /** How far the list is about to scroll as it takes the order, in dp, and the rows down with it. */
  readonly jump?: SharedValue<number> | undefined;
  /** The key of a row the list keeps in its place through the reorder, which stays whole there. */
  readonly stays?: (() => string | undefined) | undefined;
};

/**
 * A list as it takes another order: the rows in sight stay whole while the new order is laid out,
 * then fade out as the ones in their place fade in after them, in the one change that swaps them
 * (#3358). Fading first left the list empty for as long as drawing the new rows took. A row of the
 * new order is another row to the list, by its [listKey], so each old one leaves by [leave] where
 * it stands and each new one comes by [enter]; the phone runs both, with nothing drawn again.
 * Give both to an `OrderRow` with [inSight], which keeps touches off the new rows until they show.
 * [orders] counts the reorders; any other change of [rows] shows at once.
 */
export function useOrderFade<Rows>(rows: Rows, orders: number, { moves, jump, stays }: OrderFade) {
  // Read by the transitions on the UI thread, and set there before the new order is drawn.
  const turning = useSharedValue(false);
  const carried = useSharedValue(0);
  const turnOf = useSharedValue(orders);
  /** Whether no row of this turn has left or come yet. */
  const fresh = useSharedValue(false);
  /** How much of the last order's rows shows: they all come in on this one clock. */
  const coming = useSharedValue(1);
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

  const last = useRef(orders);
  const forgets = useRef<ReturnType<typeof setTimeout>>(undefined);
  const settle = useCallback(
    (turn: number) => {
      if (turn !== last.current) return;
      clearTimeout(forgets.current);
      turning.set(false);
      seen.set(turn);
    },
    [turning, seen],
  );
  useLayoutEffect(() => {
    if (!waits) return;
    last.current = orders;
    const begin = () => {
      if (last.current === orders) setReady({ orders, stays: stays?.() });
    };
    scheduleOnUI(() => {
      "worklet";
      carried.set(jump?.get() ?? 0);
      turnOf.set(orders);
      fresh.set(true);
      turning.set(true);
      scheduleOnRN(begin);
    });
    return () => {
      clearTimeout(forgets.current);
      forgets.current = setTimeout(settle, FORGOTTEN, orders);
    };
  }, [waits, orders, stays, jump, turning, carried, turnOf, fresh, settle]);
  useEffect(() => () => clearTimeout(forgets.current), []);

  /** Starts the clock of a turn's rows, with the first of them that Android takes in or out. */
  const start = useCallback(() => {
    "worklet";
    if (!fresh.get()) return;
    fresh.set(false);
    const turn = turnOf.get();
    const duration = layoutDuration(MOTION_MS.tabSwitch);
    if (duration === 0) {
      coming.set(1);
      scheduleOnRN(settle, turn);
      return;
    }
    coming.set(0);
    coming.set(
      withDelay(
        layoutDuration(MOTION_MS.skipOut),
        withTiming(1, timingConfig(duration), (finished) => {
          "worklet";
          if (finished) scheduleOnRN(settle, turn);
        }),
      ),
    );
  }, [fresh, turnOf, coming, settle]);

  const enter = useCallback((): LayoutAnimation => {
    "worklet";
    const duration = layoutDuration(MOTION_MS.tabSwitch);
    // A row that scrolls into the last order while the next one is laid out is simply there.
    if (!turning.get() || turnOf.get() !== turned) return still();
    start();
    if (duration === 0) return still();
    // One that mounts after the others, as the list scrolls, comes in from where they are.
    const from = coming.get();
    return {
      initialValues: { opacity: from },
      animations: {
        opacity:
          from > 0
            ? withTiming(1, timingConfig(duration * (1 - from)))
            : withDelay(layoutDuration(MOTION_MS.skipOut), withTiming(1, timingConfig(duration))),
      },
    };
  }, [turning, turnOf, turned, start, coming]);
  const leave = useCallback(
    (frame: ExitAnimationsValues): LayoutAnimation => {
      "worklet";
      if (!turning.get()) return still();
      start();
      const left = leaveContent(frame);
      // Only what leaves with the turn was there before the list scrolled.
      const by = coming.get() > 0 ? 0 : carried.get();
      if (by === 0 || left.animations.opacity === undefined) return left;
      const duration = layoutDuration(MOTION_MS.skipOut);
      return {
        initialValues: { ...left.initialValues, transform: [{ translateY: by }] },
        animations: {
          ...left.animations,
          transform: [{ translateY: withTiming(by, timingConfig(duration)) }],
        },
      };
    },
    [turning, carried, start, coming],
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
    enter,
    leave,
    inSight,
    listKey,
  };
}
