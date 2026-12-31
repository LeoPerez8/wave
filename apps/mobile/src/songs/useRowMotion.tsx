import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  useSharedValue,
  type EntryAnimationsValues,
  type LayoutAnimationFunction,
} from "react-native-reanimated";

import { listPassing } from "@/catalog/spineScrub";
import { useScreenSight } from "@/lib/screenSight";
import { motionDuration, useReducedMotion } from "@/motion/motionDuration";
import { enterContent } from "@/motion/MotionSlot";
import { OrderRow } from "@/motion/OrderRow";
import { rowTransition } from "@/motion/rowTransition";
import { useOrderFade } from "@/motion/useOrderFade";

import { changedAbove, rowChange, type RowChange, type ShownList } from "./rowChange";
import type { FingerLift } from "./useTurnTaps";

/** What of a list's state its rows' motion follows; a list without it changes at once. */
export type RowMotion = Partial<Pick<ShownList<unknown>, "sort" | "query" | "reorders">> & {
  /** The first row in sight, by key, for a list that keeps it in place as rows above it change. */
  readonly anchor?: (() => string | undefined) | undefined;
  /** How its rows move, for a list that times it by itself. */
  readonly moves?: LayoutAnimationFunction | undefined;
};

const STILL = { initialValues: {}, animations: {} };

/**
 * A song list's rows as it is sorted, narrowed by Find, or takes a song in or out: the list draws
 * the [rows] given back, and tells them apart by [listKey], which is another in the next order. One
 * value for the whole list: a row holds none, and scrolling, which also mounts and moves cells, is
 * outside the moment a change lasts.
 */
export function useRowMotion<T>(
  given: readonly T[],
  keyOf: (item: T, index: number) => string,
  motion: RowMotion | undefined,
  finger?: Pick<FingerLift, "whenLifted" | "onRowTouch">,
) {
  const reduced = useReducedMotion();
  const sight = useScreenSight();
  const list: ShownList<T> = {
    rows: given,
    sort: motion?.sort,
    reorders: motion?.reorders,
    query: motion?.query ?? "",
  };
  const [shown, setShown] = useState<{
    list: ShownList<T>;
    before: readonly T[];
    change: RowChange;
    orders: number;
  }>({ list, before: given, change: { kind: "none" }, orders: 0 });
  let { change, before, orders } = shown;
  if (motion !== undefined && shown.list.rows !== given) {
    before = shown.list.rows;
    change = rowChange(shown.list, list, keyOf);
    if (change.kind === "sorted") orders++;
    setShown({ list, before, change, orders });
  }
  const anchor = motion?.anchor;
  const chosen = change.kind === "sorted" && change.chosen;
  const {
    rows,
    enter: enterOrder,
    leave,
    inSight,
    listKey: turned,
    whenSettled,
  } = useOrderFade(given, orders, {
    moves: !reduced,
    stays: chosen ? undefined : anchor,
    whenLifted: finger?.whenLifted,
  });
  const until = useSharedValue(0);
  const last = useRef(change);
  useLayoutEffect(() => {
    if (last.current === change) return;
    last.current = change;
    const first = change.kind === "moved" ? anchor?.() : undefined;
    const stays = first !== undefined && changedAbove(before, given, keyOf, first);
    const moves = change.kind === "moved" && !reduced && !stays && sight.visible();
    until.set(moves ? Date.now() + motionDuration(MOTION_MS.skipIn) : 0);
  }, [change, before, given, keyOf, reduced, sight, until, anchor]);

  const slide = useCallback<LayoutAnimationFunction>(
    (frame) => {
      "worklet";
      return Date.now() < until.get() ? rowTransition(frame) : STILL;
    },
    [until],
  );
  const enter = useCallback(
    (frame: EntryAnimationsValues) => {
      "worklet";
      return Date.now() < until.get() ? enterContent(frame) : STILL;
    },
    [until],
  );
  const arrived = change.kind === "moved" ? change.arrived : undefined;
  const follows = motion !== undefined;
  const onRowTouch = finger?.onRowTouch;
  const wrap = useCallback(
    (row: ReactNode, key: string, turns = true): ReactNode => {
      if (!follows) return row;
      // A jump's rows are simply there, however lately they came in (`jumpWithRows`).
      const comes = arrived?.has(key) === true && !listPassing.get();
      return (
        <OrderRow
          inSight={turns ? inSight : undefined}
          song={key}
          turned={turns && turned(key) !== key}
          comes={comes}
          entering={reduced ? undefined : comes ? enter : turns ? enterOrder : undefined}
          exiting={turns && !reduced ? leave : undefined}
          onTouchStart={onRowTouch}
        >
          {row}
        </OrderRow>
      );
    },
    [follows, arrived, inSight, turned, leave, enter, enterOrder, reduced, onRowTouch],
  );
  const listKey = useCallback(
    (item: T, index: number) => turned(keyOf(item, index)),
    [turned, keyOf],
  );
  return {
    rows,
    wrap,
    slide: follows ? (motion.moves ?? slide) : undefined,
    /** A row's key in the list. */
    listKey,
    /** The same, from its own key. */
    turned,
    inSight,
    whenSettled,
    sorted: chosen,
  };
}
