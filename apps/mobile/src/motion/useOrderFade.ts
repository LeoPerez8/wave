import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  useSharedValue,
  withDelay,
  withTiming,
  type ExitAnimationsValues,
  type LayoutAnimation,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { layoutDuration, motionDuration, timingConfig } from "./motionDuration";
import { leaveContent } from "./MotionSlot";

/** What ends a row's key in the list in every other order it takes. */
const TURNED = "~";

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
 * [orders] counts the reorders; any other change of [rows] shows at once.
 */
export function useOrderFade<Rows>(rows: Rows, orders: number, { moves, jump, stays }: OrderFade) {
  // Read by the transitions on the UI thread, and set there before the new order is drawn.
  const turning = useSharedValue(false);
  const carried = useSharedValue(0);
  const [shown, setShown] = useState<{
    rows: Rows;
    orders: number;
    kept: { key: string; order: number } | undefined;
  }>({ rows, orders, kept: undefined });
  /** The last reorder the transitions are ready for, and the row that stays through it. */
  const [ready, setReady] = useState<{ orders: number; stays: string | undefined }>({
    orders,
    stays: undefined,
  });
  const waits = moves && shown.orders !== orders && ready.orders !== orders;
  let { kept } = shown;
  if (!waits && (shown.rows !== rows || shown.orders !== orders)) {
    if (shown.orders !== orders)
      kept =
        moves && ready.stays !== undefined
          ? { key: ready.stays, order: kept?.key === ready.stays ? kept.order : shown.orders % 2 }
          : undefined;
    setShown({ rows, orders, kept });
  }

  const turns = useRef(0);
  useLayoutEffect(() => {
    if (!waits) return;
    const turn = ++turns.current;
    const begin = () => {
      if (turn === turns.current) setReady({ orders, stays: stays?.() });
    };
    const close = () => {
      if (turn === turns.current) turning.set(false);
    };
    scheduleOnUI(() => {
      "worklet";
      carried.set(jump?.get() ?? 0);
      turning.set(true);
      scheduleOnRN(begin);
    });
    // Rows that mount once the old ones have gone, as the list scrolls, are simply there.
    return () => void setTimeout(close, motionDuration(MOTION_MS.skipOut));
  }, [waits, orders, stays, jump, turning, carried]);

  const enter = useCallback((): LayoutAnimation => {
    "worklet";
    const duration = layoutDuration(MOTION_MS.tabSwitch);
    if (!turning.get() || duration === 0) return still();
    return {
      initialValues: { opacity: 0 },
      animations: {
        opacity: withDelay(
          layoutDuration(MOTION_MS.skipOut),
          withTiming(1, timingConfig(duration)),
        ),
      },
    };
  }, [turning]);
  const leave = useCallback(
    (frame: ExitAnimationsValues): LayoutAnimation => {
      "worklet";
      if (!turning.get()) return still();
      const left = leaveContent(frame);
      const by = carried.get();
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
    [turning, carried],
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
    turning,
    enter,
    leave,
    listKey,
  };
}
