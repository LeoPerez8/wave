import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Animated, {
  useSharedValue,
  withTiming,
  type LayoutAnimationFunction,
} from "react-native-reanimated";

import { motionDuration, timingConfig, useReducedMotion } from "./motionDuration";
import { rowTransition } from "./rowTransition";

const NONE: ReadonlySet<string> = new Set();
const NO_KEYS: readonly string[] = [];
const STILL = { initialValues: {}, animations: {} };

/** The keys of [after] that weren't in [before]. */
export const arrivedKeys = (
  before: readonly string[],
  after: readonly string[],
): ReadonlySet<string> => {
  const old = new Set(before);
  return new Set(after.filter((key) => !old.has(key)));
};

const sameKeys = (one: readonly string[], other: readonly string[]): boolean =>
  one === other || (one.length === other.length && one.every((key, at) => key === other[at]));

/**
 * Rows that join a list already on screen fade in, and the ones there glide to their new places. The
 * whole read shares one clock: a recycled cell joins at the current opacity and never replays, and
 * no row mounts an animation of its own.
 *
 * - [scope] is what the list shows (a tab): in another one every row fades in and none glides.
 * - [fresh] "still": in another scope the rows just land (a search as it's typed).
 * - [arrives] false, before or after the change: it just lands (a first read from the phone).
 * - [query] is what Find narrows the list to: under other words the rows glide even as they land.
 *
 * Give the list `moveRow` as its `itemLayoutAnimation`, wrap each row with `decorateRow` (or use
 * `arrivalOf` on a wrapper it has), and put `decorateRow` in its `extraData`.
 */
export function useRowArrivals<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  {
    scope,
    fresh = "fade",
    arrives = true,
    query,
  }: {
    scope?: string | undefined;
    fresh?: "fade" | "still";
    arrives?: boolean;
    query?: string | undefined;
  } = {},
) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(1);
  /** Until when the rows glide: scrolling, which also moves cells, is outside that moment. */
  const until = useSharedValue(0);
  const arriving = useMemo(() => ({ opacity }), [opacity]);
  const keys = useMemo(() => (arrives ? items.map(keyOf) : NO_KEYS), [arrives, items, keyOf]);
  const [batch, setBatch] = useState({ keys, scope, arrives, added: NONE });
  const moved = scope !== batch.scope;
  if (moved || arrives !== batch.arrives || !sameKeys(keys, batch.keys)) {
    const lands = !arrives || !batch.arrives || (moved && fresh === "still");
    const added = lands ? NONE : arrivedKeys(moved ? [] : batch.keys, keys);
    setBatch({
      keys,
      scope,
      arrives,
      // Rows leaving or changing order don't cut short a fade the others are in.
      added: !lands && !moved && added.size === 0 ? batch.added : added,
    });
  }
  const { added } = batch;
  const previous = useRef({ added, scope, query });
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { added, scope, query };
    until.set(
      (arrives || before.query !== query) && before.scope === scope
        ? Date.now() + motionDuration(MOTION_MS.skipIn)
        : 0,
    );
    if (before.added === added) return;
    if (reduced || added.size === 0) {
      opacity.set(1);
      return;
    }
    opacity.set(0);
    opacity.set(withTiming(1, timingConfig(motionDuration(MOTION_MS.tabSwitch))));
  }, [keys, added, scope, query, arrives, reduced, opacity, until]);
  // Legend List owns the positions. Its animated container stays installed whatever the setting.
  const moveRow = useCallback<LayoutAnimationFunction>(
    (frame) => {
      "worklet";
      return reduced || Date.now() >= until.get() ? STILL : rowTransition(frame);
    },
    [reduced, until],
  );
  const arrivalOf = useCallback(
    (key: string) => (added.has(key) ? arriving : undefined),
    [added, arriving],
  );
  const decorateRow = useCallback(
    (row: ReactNode, item: T) => (
      <Animated.View style={arrivalOf(keyOf(item))}>{row}</Animated.View>
    ),
    [arrivalOf, keyOf],
  );
  return { decorateRow, arrivalOf, moveRow };
}
