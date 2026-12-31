import { makeExternalStore } from "@wave/client/externalStore";
import { MOTION_MS } from "@wave/core";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Animated, {
  useSharedValue,
  type EntryAnimationsValues,
  type LayoutAnimationFunction,
} from "react-native-reanimated";

import { useScreenSight } from "@/lib/screenSight";
import { keyframes, type KeyframeStyle } from "@/motion/keyframes";
import { motionDuration, useReducedMotion } from "@/motion/motionDuration";
import { enterContent } from "@/motion/MotionSlot";
import { rowTransition } from "@/motion/rowTransition";

import { changedAbove, rowChange, type RowChange, type ShownList } from "./rowChange";
import { leftToWalk, planRowWalk, type RowMove, type RowsInSight, type RowWalk } from "./rowWalk";

/** What of a list's state its rows' motion follows; a list without it changes at once. */
export type RowMotion = Partial<Pick<ShownList<unknown>, "sort" | "query" | "reorders">> & {
  /** The first row in sight, by key, for a list that keeps it in place as rows above it change. */
  readonly anchor?: (() => string | undefined) | undefined;
};

const STILL = { initialValues: {}, animations: {} };

/** A walk under way: when it began, how long it takes, and what each row in it does. */
interface Walking {
  readonly walk: RowWalk;
  readonly began: number;
  readonly ms: number;
  readonly styles: ReadonlyMap<string, KeyframeStyle>;
  /** What the rows without a style of their own do, in a list that doesn't tell where its rows are. */
  readonly others?: KeyframeStyle;
}

const percent = (part: number): string => `${Math.round(part * 1000) / 10}%`;

/** Only a row that moves is given one. */
const walkStyle = ({ from, shows }: RowMove, ms: number): KeyframeStyle => {
  const hidden = shows === undefined ? {} : { opacity: 0 };
  const seen = shows === undefined ? {} : { opacity: 1 };
  return keyframes(
    {
      "0%": { transform: [{ translateY: from }], ...hidden },
      ...(shows === undefined || shows[0] < 0.001 ? {} : { [percent(shows[0])]: hidden }),
      ...(shows === undefined || shows[1] >= 1 ? {} : { [percent(shows[1])]: seen }),
      "100%": { transform: [{ translateY: 0 }], ...seen },
    },
    ms,
  );
};

const NO_WALK: RowWalk = { moves: new Map(), leaving: [] };
const NO_STYLES: ReadonlyMap<string, KeyframeStyle> = new Map();

const fadeStyle = (ms: number): KeyframeStyle =>
  keyframes({ "0%": { opacity: 0 }, "100%": { opacity: 1 } }, ms);

/** What a copy of a row leaving for a place out of sight does. */
const leaveStyle = (by: number, ms: number): KeyframeStyle =>
  keyframes(
    { "0%": { transform: [{ translateY: 0 }] }, "100%": { transform: [{ translateY: by }] } },
    ms,
  );

/**
 * A song list's rows as it is sorted, narrowed by Find, or takes a song in or out. One value for
 * the whole list: a row holds none, and scrolling, which also mounts and moves cells, is outside
 * the moment a change lasts. [sightOf] tells where the rows are as an order changes; without it, the
 * new order fades in.
 */
export function useRowMotion<T>(
  rows: readonly T[],
  keyOf: (item: T, index: number) => string,
  motion: RowMotion | undefined,
  {
    isSong,
    sightOf,
  }: { isSong?: (item: T) => boolean; sightOf?: () => RowsInSight | undefined } = {},
) {
  const reduced = useReducedMotion();
  const sight = useScreenSight();
  const list: ShownList<T> = {
    rows,
    sort: motion?.sort,
    reorders: motion?.reorders,
    query: motion?.query ?? "",
  };
  const [shown, setShown] = useState<{
    list: ShownList<T>;
    before: readonly T[];
    change: RowChange;
  }>({ list, before: rows, change: { kind: "none" } });
  let { change, before } = shown;
  if (motion !== undefined && shown.list.rows !== rows) {
    before = shown.list.rows;
    change = rowChange(shown.list, list, keyOf);
    setShown({ list, before, change });
  }
  const [walks] = useState(() => makeExternalStore<Walking | null>(null));
  const walking = useSyncExternalStore(walks.subscribe, walks.get);
  const until = useSharedValue(0);
  const last = useRef(change);
  const anchor = motion?.anchor;
  useLayoutEffect(() => {
    if (last.current === change) return;
    last.current = change;
    const first = change.kind === "moved" ? anchor?.() : undefined;
    const stays = first !== undefined && changedAbove(before, rows, keyOf, first);
    const moves = !reduced && !stays && sight.visible();
    until.set(moves && change.kind === "moved" ? Date.now() + motionDuration(MOTION_MS.skipIn) : 0);
    if (change.kind !== "sorted") return;
    if (!moves) return;
    const now = Date.now();
    if (sightOf === undefined) {
      const ms = motionDuration(MOTION_MS.tabSwitch);
      walks.set({ walk: NO_WALK, began: now, ms, styles: NO_STYLES, others: fadeStyle(ms) });
      return;
    }
    const place = sightOf();
    if (place === undefined) return;
    const earlier = walks.get();
    // An order that came by itself may bring the list's own scroll with it, so nothing walks.
    const walk = planRowWalk({
      before,
      after: rows,
      keyOf,
      isSong: change.chosen && isSong !== undefined ? isSong : () => false,
      sight: place,
      away: (key) =>
        earlier === null ? 0 : leftToWalk(earlier.walk, key, (now - earlier.began) / earlier.ms),
    });
    const moving =
      walk.leaving.length > 0 || [...walk.moves.values()].some(({ from }) => from !== 0);
    const ms = motionDuration(moving ? MOTION_MS.rowsWalk : MOTION_MS.tabSwitch);
    const styles = new Map([...walk.moves].map(([key, move]) => [key, walkStyle(move, ms)]));
    // Before the new order is painted, so no row is seen in its place first.
    walks.set({ walk, began: now, ms, styles });
  }, [change, before, rows, keyOf, isSong, sightOf, reduced, sight, until, walks, anchor]);
  useLayoutEffect(() => {
    if (walking === null) return;
    const timer = setTimeout(() => walks.set(null), walking.ms);
    return () => clearTimeout(timer);
  }, [walking, walks]);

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
  const styles = walking?.styles;
  const others = walking?.others;
  const wrap = useCallback(
    (row: ReactNode, key: string): ReactNode => {
      if (!follows) return row;
      // Mounted anew only where a song has just come in: any other cell keeps its row as it recycles.
      const comes = arrived?.has(key) === true;
      return (
        <Animated.View
          key={comes ? key : "row"}
          style={styles?.get(key) ?? others}
          entering={comes && !reduced ? enter : undefined}
        >
          {row}
        </Animated.View>
      );
    },
    [follows, arrived, styles, others, enter, reduced],
  );
  // A finger scrolls the rows away from under the copies, which don't scroll with them.
  const dropLeaving = useCallback(() => {
    const now = walks.get();
    if (now !== null && now.walk.leaving.length > 0)
      walks.set({ ...now, walk: { ...now.walk, leaving: [] } });
  }, [walks]);
  return {
    wrap,
    dropLeaving,
    slide: follows ? slide : undefined,
    walking,
    sorted: change.kind === "sorted" && change.chosen,
  };
}

/**
 * Copies of the rows a new order takes out of sight, going down over the list, whose own cells
 * already show other songs. [draw] gives a row as it looks, without its actions.
 */
export function LeavingRows({
  walking: { walk, ms },
  left,
  right,
  draw,
}: {
  walking: Walking;
  left: number;
  right: number;
  draw: (key: string) => ReactNode;
}) {
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute bottom-0 top-0 overflow-hidden"
      style={{ left, right }}
    >
      {walk.leaving.map((row) => (
        <Animated.View
          key={row.key}
          className="absolute left-0 right-0 bg-background"
          style={[{ top: row.top }, leaveStyle(row.by, ms)]}
        >
          {draw(row.key)}
        </Animated.View>
      ))}
    </Animated.View>
  );
}
