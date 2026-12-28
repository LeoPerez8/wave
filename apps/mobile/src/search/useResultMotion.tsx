import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useRef, type ReactNode } from "react";
import Animated, {
  useReducedMotion,
  useSharedValue,
  type EntryAnimationsValues,
  type ExitAnimationsValues,
  type LayoutAnimationFunction,
} from "react-native-reanimated";
import { useScreenSight } from "@/lib/screenSight";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { rowTransition } from "@/motion/rowTransition";
import type { ResultRow } from "./rows";

const online = (row: ResultRow) =>
  row.type.startsWith("yt") ||
  row.type === "skeleton" ||
  row.type === "geniusState" ||
  row.type === "geniusLyric" ||
  (row.type === "note" && row.key !== "note:library");

type Change = { until: number; added: string[]; removed: string[] };

/** A recycled cell can mount long after its answer arrived. Only the keys changed by
 * this answer can fade, during its placement and inside the window. The position
 * transition belongs to Legend's container, which skips reuse for a different key. */
export function useResultMotion(query: string | null, rows: readonly ResultRow[]) {
  const reduced = useReducedMotion();
  const sight = useScreenSight();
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
    const old = new Set(before.rows.filter(online).map((row) => row.key));
    const added: string[] = [];
    for (const row of rows) if (online(row) && !old.delete(row.key)) added.push(row.key);
    change.set(
      added.length || old.size
        ? { until: Date.now() + MOTION_MS.skipIn, added, removed: [...old] }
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
      if (!online(row)) return child;
      const key = row.key;
      const enter = (frame: EntryAnimationsValues) => {
        "worklet";
        const update = change.get();
        return update &&
          Date.now() < update.until &&
          frame.targetGlobalOriginY < frame.windowHeight &&
          frame.targetGlobalOriginY + frame.targetHeight > 0 &&
          update.added.includes(key)
          ? enterContent()
          : { initialValues: {}, animations: {} };
      };
      const leave = (frame: ExitAnimationsValues) => {
        "worklet";
        const update = change.get();
        return update &&
          Date.now() < update.until &&
          frame.currentGlobalOriginY < frame.windowHeight &&
          frame.currentGlobalOriginY + frame.currentHeight > 0 &&
          update.removed.includes(key)
          ? leaveContent()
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
    [change, reduced],
  );
  return { decorate, listMotion: { animated: true, itemLayoutAnimation } };
}
