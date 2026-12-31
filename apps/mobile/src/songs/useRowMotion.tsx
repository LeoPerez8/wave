import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type EntryAnimationsValues,
  type LayoutAnimationFunction,
} from "react-native-reanimated";

import { useScreenSight } from "@/lib/screenSight";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { enterContent } from "@/motion/MotionSlot";
import { rowTransition } from "@/motion/rowTransition";

import { changedAbove, rowChange, type RowChange, type ShownList } from "./rowChange";

/** What of a list's state its rows' motion follows; a list without it changes at once. */
export type RowMotion = Partial<Pick<ShownList<unknown>, "sort" | "query">> & {
  /** The first row in sight, by key, for a list that keeps it in place as rows above it change. */
  readonly anchor?: (() => string | undefined) | undefined;
};

const STILL = { initialValues: {}, animations: {} };

/**
 * A song list's rows as it is sorted, narrowed by Find, or takes a song in or out. One value for
 * the whole list: a row holds none, and scrolling, which also mounts and moves cells, is outside
 * the moment a change lasts.
 */
export function useRowMotion<T>(
  rows: readonly T[],
  keyOf: (item: T, index: number) => string,
  motion: RowMotion | undefined,
) {
  const reduced = useReducedMotion();
  const sight = useScreenSight();
  const list: ShownList<T> = { rows, sort: motion?.sort, query: motion?.query ?? "" };
  const [shown, setShown] = useState<{ list: ShownList<T>; change: RowChange }>({
    list,
    change: { kind: "none" },
  });
  let { change } = shown;
  if (motion !== undefined && shown.list.rows !== rows) {
    change = rowChange(shown.list, list, keyOf);
    setShown({ list, change });
  }
  const until = useSharedValue(0);
  const opacity = useSharedValue(1);
  const last = useRef(change);
  const drawn = useRef(rows);
  const anchor = motion?.anchor;
  useLayoutEffect(() => {
    const before = drawn.current;
    drawn.current = rows;
    if (last.current === change) return;
    last.current = change;
    const first = change.kind === "moved" ? anchor?.() : undefined;
    const stays = first !== undefined && changedAbove(before, rows, keyOf, first);
    const moves = !reduced && !stays && sight.visible();
    until.set(moves && change.kind === "moved" ? Date.now() + motionDuration(MOTION_MS.skipIn) : 0);
    if (moves && change.kind === "sorted") {
      opacity.set(0);
      opacity.set(withTiming(1, timingConfig(motionDuration(MOTION_MS.tabSwitch))));
    } else opacity.set(1);
  }, [change, reduced, sight, until, opacity, rows, keyOf, anchor]);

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
  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  const arrived = change.kind === "moved" ? change.arrived : undefined;
  const follows = motion !== undefined;
  const wrap = useCallback(
    (row: ReactNode, key: string): ReactNode => {
      if (!follows) return row;
      // Mounted anew only where a song has just come in: any other cell keeps its row as it recycles.
      const comes = arrived?.has(key) === true;
      return (
        <Animated.View
          key={comes ? key : "row"}
          style={fade}
          entering={comes && !reduced ? enter : undefined}
        >
          {row}
        </Animated.View>
      );
    },
    [follows, arrived, fade, enter, reduced],
  );
  return { wrap, slide: follows ? slide : undefined };
}
