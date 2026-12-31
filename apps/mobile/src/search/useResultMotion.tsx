import { motionDuration, useReducedMotion } from "@/motion/motionDuration";
import { MOTION_MS, type SearchFilter } from "@wave/core";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Animated, {
  useSharedValue,
  type EntryAnimationsValues,
  type ExitAnimationsValues,
  type LayoutAnimationFunction,
} from "react-native-reanimated";
import { useScreenSight } from "@/lib/screenSight";
import { keyframes } from "@/motion/keyframes";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { arrivedKeys, useRowArrivals } from "@/motion/rowArrivals";
import { rowTransition } from "@/motion/rowTransition";
import type { ResultRow } from "./rows";

const online = (row: ResultRow) =>
  row.type.startsWith("yt") ||
  row.type === "skeleton" ||
  row.type === "geniusState" ||
  row.type === "geniusLyric" ||
  (row.type === "note" && row.key !== "note:library");

type Change = { until: number; added: string[]; removed: string[] };

/** The rows a screen shows: those after them come from out of sight. */
const IN_SIGHT = 16;
/** How far such a row rises to its place, in dp. */
const RISE = 48;
/** Hidden by its own style, so a row is out of sight from the commit that says it rises. */
const LOW = { opacity: 0, transform: [{ translateY: RISE }] };
const risesFor = (ms: number) => [
  LOW,
  keyframes({ "0%": LOW, "100%": { opacity: 1, transform: [{ translateY: 0 }] } }, ms, "ease-out"),
];
const NONE: ReadonlySet<string> = new Set();

const rowKey = (row: ResultRow): string => row.key;

/** A recycled cell can mount long after its answer arrived. Only the keys changed by
 * this answer can fade, during its placement and inside the window. The position
 * transition belongs to Legend's container, which skips reuse for a different key.
 *
 * The Library's rows change for the same query only when the owner asks for it (Show all, a
 * filter): those that join share one fade, and keep their place in the tree as a query is typed.
 *
 * A filter turned on puts its section on top (#3331): its rows in sight slide up there, and those
 * further down rise into place together. */
export function useResultMotion(
  query: string | null,
  rows: readonly ResultRow[],
  filters: readonly SearchFilter[],
) {
  const reduced = useReducedMotion();
  const sight = useScreenSight();
  const { arrivalOf } = useRowArrivals(rows, rowKey, { scope: query ?? "", fresh: "still" });
  const previous = useRef({ query, rows });
  const change = useSharedValue<Change | null>(null);
  const [batch, setBatch] = useState({ filters, rows, rising: NONE, rises: risesFor(0) });
  if (batch.filters !== filters || batch.rows !== rows) {
    const added = !reduced && filters.length > batch.filters.length;
    setBatch({
      rises: added ? risesFor(motionDuration(MOTION_MS.filterToFront)) : batch.rises,
      filters,
      rows,
      rising: added
        ? arrivedKeys(batch.rows.slice(0, IN_SIGHT).map(rowKey), rows.map(rowKey))
        : batch.filters === filters
          ? batch.rising
          : NONE,
    });
  }
  const { rising, rises } = batch;
  useEffect(() => {
    if (rising.size === 0) return;
    const timer = setTimeout(
      // Up by now: a row that scrolls back later is simply there.
      () => setBatch((now) => (now.rising === rising ? { ...now, rising: NONE } : now)),
      motionDuration(MOTION_MS.filterToFront),
    );
    return () => clearTimeout(timer);
  }, [rising]);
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
      const rose = rising.has(key);
      if (!online(row))
        return <Animated.View style={rose ? rises : arrivalOf(key)}>{child}</Animated.View>;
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
        // The list gives a cell out of sight to another row, and what leaves stays drawn for a frame:
        // only a row that goes with its cell has anything to leave with.
        <Animated.View exiting={reduced ? undefined : leave}>
          <Animated.View
            key={key}
            entering={reduced || rose ? undefined : enter}
            style={rose ? rises : undefined}
          >
            {child}
          </Animated.View>
        </Animated.View>
      );
    },
    [change, reduced, arrivalOf, rising, rises],
  );
  return { decorate, listMotion: { animated: true, itemLayoutAnimation } };
}
