import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Animated, {
  makeMutable,
  useSharedValue,
  withDelay,
  withTiming,
  type LayoutAnimationFunction,
} from "react-native-reanimated";

import { motionDuration, timingConfig, useReducedMotion } from "./motionDuration";
import { rowTransition } from "./rowTransition";

const NONE: ReadonlySet<string> = new Set();
const NO_KEYS: readonly string[] = [];
/** The part of the glide by which the rows there are all but in place. */
const OPEN_BY = 0.5;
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
 *   As it is cleared what comes back fades in once they are out of its place (#3358).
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
  /** Until when the rows glide: scrolling, which also moves cells, is outside that moment. */
  const until = useSharedValue(0);
  const known = arrives || !!query;
  const keys = useMemo(() => (known ? items.map(keyOf) : NO_KEYS), [known, items, keyOf]);
  const [batch, setBatch] = useState(() => ({
    keys,
    scope,
    arrives,
    query,
    added: NONE,
    /** Another for each fade: its rows are out of sight from the commit that mounts them. */
    arriving: { opacity: makeMutable(1) },
    late: false,
  }));
  const moved = scope !== batch.scope;
  if (moved || arrives !== batch.arrives || query !== batch.query || !sameKeys(keys, batch.keys)) {
    const late = arrives && !batch.arrives && !moved && !query && !!batch.query;
    const lands = reduced || !arrives || (!batch.arrives && !late) || (moved && fresh === "still");
    const added = lands ? NONE : arrivedKeys(moved ? [] : batch.keys, keys);
    const fades = added.size > 0;
    // Rows leaving or changing order don't cut short a fade the others are in.
    const goesOn = !lands && !moved && !fades;
    setBatch({
      keys,
      scope,
      arrives,
      query,
      added: goesOn ? batch.added : added,
      arriving: fades ? { opacity: makeMutable(0) } : batch.arriving,
      late: goesOn ? batch.late : late,
    });
  }
  const { added, arriving, late } = batch;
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
    if (added.size === 0) return;
    arriving.opacity.set(
      withDelay(
        late ? motionDuration(MOTION_MS.skipIn) * OPEN_BY : 0,
        withTiming(1, timingConfig(motionDuration(MOTION_MS.tabSwitch))),
      ),
    );
  }, [keys, added, arriving, late, scope, query, arrives, until]);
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
