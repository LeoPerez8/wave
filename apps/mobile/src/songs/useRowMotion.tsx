import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  type EntryAnimationsValues,
  type LayoutAnimationFunction,
} from "react-native-reanimated";

import { useScreenSight } from "@/lib/screenSight";
import { motionDuration, useReducedMotion } from "@/motion/motionDuration";
import { enterContent } from "@/motion/MotionSlot";
import { rowTransition } from "@/motion/rowTransition";
import { useOrderFade } from "@/motion/useOrderFade";

import { changedAbove, rowChange, type RowChange, type ShownList } from "./rowChange";

/** What of a list's state its rows' motion follows; a list without it changes at once. */
export type RowMotion = Partial<Pick<ShownList<unknown>, "sort" | "query" | "reorders">> & {
  /** The first row in sight, by key, for a list that keeps it in place as rows above it change. */
  readonly anchor?: (() => string | undefined) | undefined;
};

const STILL = { initialValues: {}, animations: {} };

/**
 * A song list's rows as it is sorted, narrowed by Find, or takes a song in or out: the list draws
 * the [rows] given back, which keep the old order until it has faded out. One value for the whole
 * list: a row holds none, and scrolling, which also mounts and moves cells, is outside the moment a
 * change lasts.
 */
export function useRowMotion<T>(
  given: readonly T[],
  keyOf: (item: T, index: number) => string,
  motion: RowMotion | undefined,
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
  const { rows, opacity } = useOrderFade(given, orders, !reduced);
  const until = useSharedValue(0);
  const last = useRef(change);
  const anchor = motion?.anchor;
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
  // One style for every row, which none is given before the list first takes another order.
  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  const fades = orders > 0;
  const wrap = useCallback(
    (row: ReactNode, key: string): ReactNode => {
      if (!follows) return row;
      // Mounted anew only where a song has just come in: any other cell keeps its row as it recycles.
      const comes = arrived?.has(key) === true;
      return (
        <Animated.View
          key={comes ? key : "row"}
          style={fades ? fade : undefined}
          entering={comes && !reduced ? enter : undefined}
        >
          {row}
        </Animated.View>
      );
    },
    [follows, arrived, fades, fade, enter, reduced],
  );
  return {
    rows,
    wrap,
    slide: follows ? slide : undefined,
    /** Whether the rows have taken the fade's style: a list draws its rows again as this changes. */
    fades,
    sorted: change.kind === "sorted" && change.chosen,
  };
}
