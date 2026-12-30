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
const STILL = { initialValues: {}, animations: {} };

/** The keys of [after] that weren't in [before]. */
export const arrivedKeys = (
  before: readonly string[],
  after: readonly string[],
): ReadonlySet<string> => {
  const old = new Set(before);
  return new Set(after.filter((key) => !old.has(key)));
};

/**
 * Rows that join a list already on screen fade in, and the ones there glide to their new places. The
 * whole read shares one clock: a recycled cell joins at the current opacity and never replays, and
 * no row mounts an animation of its own.
 *
 * - [scope] is what the list shows (a tab): in another one every row fades in and none glides.
 * - [fresh] "still": in another scope the rows just land (a search as it's typed).
 * - [arrives] false, before or after the change: it just lands (a first read from the phone).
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
  }: { scope?: string | undefined; fresh?: "fade" | "still"; arrives?: boolean } = {},
) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(1);
  const gliding = useSharedValue(true);
  const arriving = useMemo(() => ({ opacity }), [opacity]);
  const [batch, setBatch] = useState({ items, scope, arrives, added: NONE });
  if (items !== batch.items || scope !== batch.scope) {
    const moved = scope !== batch.scope;
    const added =
      !arrives || !batch.arrives || (moved && fresh === "still")
        ? NONE
        : arrivedKeys(moved ? [] : batch.items.map(keyOf), items.map(keyOf));
    setBatch({
      items,
      scope,
      arrives,
      // The same rows published again don't cut short the fade they are in.
      added:
        !moved && added.size === 0 && items.length === batch.items.length ? batch.added : added,
    });
  } else if (arrives !== batch.arrives) setBatch({ ...batch, arrives });
  const { added } = batch;
  const previous = useRef({ added, scope });
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { added, scope };
    gliding.set(arrives && before.scope === scope);
    if (before.added === added) return;
    if (reduced || added.size === 0) {
      opacity.set(1);
      return;
    }
    opacity.set(0);
    opacity.set(withTiming(1, timingConfig(motionDuration(MOTION_MS.tabSwitch))));
  }, [items, added, scope, arrives, reduced, opacity, gliding]);
  // Legend List owns the positions. Its animated container stays installed whatever the setting.
  const moveRow = useCallback<LayoutAnimationFunction>(
    (frame) => {
      "worklet";
      return reduced || !gliding.get() ? STILL : rowTransition(frame);
    },
    [reduced, gliding],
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
