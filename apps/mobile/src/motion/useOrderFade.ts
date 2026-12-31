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

/** When a turn counts as over, in ms, should the phone never draw a row of it. */
const FORGOTTEN = 1000;
/** How long after its fade a turn is over, in ms: each row's own has ended by then. */
const SETTLES = 50;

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
 * then fade out as the ones in their place fade in, in the one change that swaps them (#3358).
 * Fading out first left the list empty, for as long as drawing the new rows took or, once they
 * waited for it, for a moment. A row of the
 * new order is another row to the list, by its [listKey], so each old one leaves by [leave] where
 * it stands and each new one comes by [enter]; the phone runs both, with nothing drawn again.
 * Give both to an `OrderRow` with [inSight], which keeps touches off the new rows until they show and
 * sees to it that they do.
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
  /** How much of the rows of the order before showed as it went. */
  const left = useSharedValue(1);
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
  const settle = useCallback(
    (turn: number) => {
      if (turn !== last.current) return;
      turning.set(false);
      seen.set(turn);
    },
    [turning, seen],
  );
  const settleSoon = useCallback(
    (turn: number) => void setTimeout(settle, SETTLES, turn),
    [settle],
  );
  /** Ends a turn no row has started; the clock ends any other. */
  const forget = useCallback(
    (turn: number) =>
      scheduleOnUI(() => {
        "worklet";
        if (turnOf.get() !== turn || !fresh.get()) return;
        fresh.set(false);
        scheduleOnRN(settle, turn);
      }),
    [turnOf, fresh, settle],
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
    // Runs on though the list goes away meanwhile: it may be shown again.
    return () => void setTimeout(forget, FORGOTTEN, orders);
  }, [waits, orders, stays, jump, turning, carried, turnOf, fresh, forget]);

  /** Starts the clock of a turn's rows, with the first of them that Android takes in or out. */
  const start = useCallback(() => {
    "worklet";
    if (!fresh.get()) return;
    fresh.set(false);
    const turn = turnOf.get();
    const duration = layoutDuration(MOTION_MS.tabSwitch);
    left.set(coming.get());
    if (duration === 0) {
      coming.set(1);
      scheduleOnRN(settle, turn);
      return;
    }
    coming.set(0);
    coming.set(
      withTiming(1, timingConfig(duration), (finished) => {
        "worklet";
        if (finished) scheduleOnRN(settleSoon, turn);
      }),
    );
  }, [fresh, turnOf, left, coming, settle, settleSoon]);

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
      animations: { opacity: withTiming(1, timingConfig(duration * (1 - from))) },
    };
  }, [turning, turnOf, turned, start, coming]);
  const leave = useCallback(
    (_frame?: ExitAnimationsValues): LayoutAnimation => {
      "worklet";
      const duration = layoutDuration(MOTION_MS.tabSwitch);
      if (!turning.get() || duration === 0) return still();
      start();
      // What leaves with the turn goes from what it showed, which is little of a row that another
      // order brought a moment before, and from where it stood before the list scrolled.
      const replaced = turnOf.get() !== turned;
      const by = replaced ? carried.get() : 0;
      const config = timingConfig(duration);
      return {
        initialValues: {
          opacity: replaced ? left.get() : coming.get(),
          ...(by !== 0 && { transform: [{ translateY: by }] }),
        },
        animations: {
          opacity: withTiming(0, config),
          ...(by !== 0 && { transform: [{ translateY: withTiming(by, config) }] }),
        },
      };
    },
    [turning, turnOf, turned, carried, start, left, coming],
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
