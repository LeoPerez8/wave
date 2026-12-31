import { motionDuration, useReducedMotion } from "@/motion/motionDuration";
import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useRef, type ReactNode } from "react";
import Animated, {
  useSharedValue,
  type EntryAnimationsValues,
  type ExitAnimationsValues,
  type LayoutAnimationFunction,
} from "react-native-reanimated";
import { useScreenSight } from "@/lib/screenSight";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { useRowArrivals } from "@/motion/rowArrivals";
import { rowTransition } from "@/motion/rowTransition";
import type { ResultRow } from "./rows";

const online = (row: ResultRow) =>
  row.type.startsWith("yt") ||
  row.type === "skeleton" ||
  row.type === "geniusState" ||
  row.type === "geniusLyric" ||
  (row.type === "note" && row.key !== "note:library");

type Change = { until: number; added: string[]; removed: string[] };

const rowKey = (row: ResultRow): string => row.key;

/** A recycled cell can mount long after its answer arrived. Only the keys changed by
 * this answer can fade, during its placement and inside the window. The position
 * transition belongs to Legend's container, which skips reuse for a different key.
 *
 * The Library's rows change for the same query only when the owner asks for it (Show all, a
 * filter): those that join share one fade, and keep their place in the tree as a query is typed. */
export function useResultMotion(query: string | null, rows: readonly ResultRow[]) {
  const reduced = useReducedMotion();
  const sight = useScreenSight();
  const { arrivalOf } = useRowArrivals(rows, rowKey, { scope: query ?? "", fresh: "still" });
  const previous = useRef({ query, rows });
  const change = useSharedValue<Change | null>(null);
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { query, rows };
    if (
      reduced ||
      query === null ||
      before.query !== query ||
      !sight.visible() ||
      before.rows === rows
    ) {
      change.set(null);
      return;
    }
    const old = new Set(before.rows.map(rowKey));
    const added: string[] = [];
    for (const row of rows) if (!old.delete(row.key)) added.push(row.key);
    change.set(
      added.length || old.size
        ? { until: Date.now() + motionDuration(MOTION_MS.skipIn), added, removed: [...old] }
        : null,
    );
  }, [change, query, rows, reduced, sight]);
  const itemLayoutAnimation = useCallback<LayoutAnimationFunction>(
    (frame) => {
      "worklet";
      const update = change.get();
      return update && Date.now() < update.until
        ? rowTransition(frame)
        : { initialValues: {}, animations: {} };
    },
    [change],
  );
  const decorate = useCallback(
    (child: ReactNode, row: ResultRow) => {
      const key = row.key;
      if (!online(row)) return <Animated.View style={arrivalOf(key)}>{child}</Animated.View>;
      const enter = (frame: EntryAnimationsValues) => {
        "worklet";
        const update = change.get();
        return update && Date.now() < update.until && update.added.includes(key)
          ? enterContent(frame)
          : { initialValues: {}, animations: {} };
      };
      const leave = (frame: ExitAnimationsValues) => {
        "worklet";
        const update = change.get();
        return update && Date.now() < update.until && update.removed.includes(key)
          ? leaveContent(frame)
          : { initialValues: {}, animations: {} };
      };
      return (
        <Animated.View
          key={key}
          entering={reduced ? undefined : enter}
          exiting={reduced ? undefined : leave}
        >
          {child}
        </Animated.View>
      );
    },
    [change, reduced, arrivalOf],
  );
  return { decorate, listMotion: { animated: true, itemLayoutAnimation } };
}
