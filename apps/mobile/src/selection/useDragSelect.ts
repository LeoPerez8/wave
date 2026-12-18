import type { LegendListRef } from "@legendapp/list/react-native";
import {
  coveredEdges,
  dragSelectTo,
  edgeScrollSpeed,
  endDragSelect,
  startDragSelect,
  type DragSelect,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ComponentRef,
  type RefObject,
} from "react";
import { AccessibilityInfo, type View } from "react-native";
import { usePanGesture } from "react-native-gesture-handler";

import { grid } from "@/catalog/grid";
import { useLocalisation } from "@/localisation/localisation";
import { measureRect, measureRectNow } from "@/motion/measureRect";

import { keyedRows } from "./dragRows";
import { selectToHereIn } from "./selectToHere";
import { currentSelection, dragSelectBegan, touchBegan } from "./selection";
import { selectionChromeEdges } from "./selectionChromeEdges";
import type { ListSelection } from "./useListSelection";

/** How far the finger travels before a press on a row becomes a drag-select (a tap stays a tap). */
const DRAG_SLOP = 8;

export interface DragSelectOptions<T> {
  readonly list: RefObject<LegendListRef | null>;
  /** The rows as the list shows them now (after its sort and its search). */
  readonly data: readonly T[];
  /** A row's selection key. */
  readonly keyOf: (item: T) => string;
  /** False for rows that can't be checked (an unavailable entry); passed over. */
  readonly canCheck?: ((item: T) => boolean) | undefined;
  /**
   * The list's `useListSelection`, whose keys [keyOf] gives: a list whose rows map to the items
   * it selects (an album's tracks under their disc heads) passes the items' selection.
   */
  readonly selection: Pick<ListSelection<unknown>, "selecting" | "set">;
  /**
   * The least scroll offset the edge auto-scroll goes up to: a list whose find field waits above
   * its head (pull down to find) passes its height, so selecting never pulls the field into view.
   * A list scrolled above it already stays where it is.
   */
  readonly scrollFloor?: number | undefined;
}

/**
 * Drag-select (A3), a photo gallery's: while the list is selecting, a finger dragged over its
 * rows checks (or, starting on a checked row, unchecks) every row between where it started and
 * where it is; moving back returns rows to how they were. Held near the top or bottom edge, the
 * list scrolls by itself, faster the closer to the edge and the longer it's held, and the rows
 * passing under the finger keep changing. One light haptic plays as the drag starts, none per row.
 * Each edge zone is one row high and starts where the list shows: under the selection header and
 * above the selection bar where they float over it (`selectionChromeEdges`, measured as the drag
 * starts, so a heading wrapped at large text moves the top zone down). The list's frame is the
 * view given [frameRef].
 *
 * The list itself doesn't scroll by touch while selecting (`scrollEnabled` false): only through
 * the A–Z spine and this auto-scroll (with a search active, no spine: the edges only), and a pull
 * down never reveals a find field ([scrollFloor]). The row under the finger keeps no press: the
 * gesture cancels its touch as it starts (`cancelsJSResponder`), and a tap that still arrives from
 * the drag's finger is dropped (`dragSelectBegan`). Unchecking every row ends selection mode only
 * when the finger lifts.
 *
 * Core decides which rows change (`dragSelectTo`) and how fast the edge scrolls
 * (`edgeScrollSpeed`); this owns the gesture. Any list of rows can use it: it needs the list's
 * ref, its rows in order, their keys and the list's `useListSelection`.
 *
 * TalkBack gets the same range without dragging (decision 8): a list given this hook offers
 * "Select to here" on each song row while selecting (`SongList`), which runs [selectTo]: it
 * checks from the last checked row to that row in the rows' order now (an active search limits
 * it), only adding, and TalkBack says the new count ("27 selecionadas").
 */
export function useDragSelect<T>({
  list,
  data,
  keyOf,
  canCheck,
  selection,
  scrollFloor = 0,
}: DragSelectOptions<T>) {
  const latest = useRef({ data, keyOf, canCheck, selection, scrollFloor });
  useLayoutEffect(() => {
    latest.current = { data, keyOf, canCheck, selection, scrollFloor };
  });
  const { strings } = useLocalisation();
  const drag = useRef<DragSelect<string> | null>(null);
  const header = useRef(0);
  /** The view around the list (`SongList`'s gesture frame): its place in the window. */
  const frameRef = useRef<ComponentRef<typeof View>>(null);
  /** Its place as last laid out, for when it can't be read at once (the web canvas). */
  const framePlace = useRef<{ top: number; bottom: number } | undefined>(undefined);
  const finger = useRef({
    y: 0,
    height: 0,
    covered: { top: 0, bottom: 0 },
    zoneSince: -1,
    frame: 0,
    lastTick: 0,
    floor: 0,
  });

  /** The row under [y] (the finger's place in the list's frame), clamped to the list. */
  const rowAt = useCallback(
    (y: number): number => {
      const state = list.current?.getState();
      const count = latest.current.data.length;
      if (state === undefined || count === 0) return -1;
      // The list's rows sit under its header: their positions count from its end.
      const at = state.scroll + y - header.current;
      let low = 0;
      let high = count - 1;
      while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (state.positionAtIndex(middle) <= at) low = middle;
        else high = middle - 1;
      }
      return low;
    },
    [list],
  );

  const moveTo = useCallback(
    (y: number) => {
      const current = drag.current;
      if (current === null) return;
      const step = dragSelectTo(current, rowAt(y));
      if (step.changed.length === 0) return;
      drag.current = step.drag;
      latest.current.selection.set(step.drag.selection);
    },
    [rowAt],
  );

  // The edge auto-scroll: one frame callback while a drag-select runs.
  const scrollFrames = useCallback(() => {
    const frame = (time: number): void => {
      if (drag.current === null) return;
      const state = list.current?.getState();
      const f = finger.current;
      const { top, bottom } = f.covered;
      const edges = { height: f.height - top - bottom, row: grid.row };
      const y = f.y - top;
      const inZone = edgeScrollSpeed(y, 0, edges) !== 0;
      if (!inZone) f.zoneSince = -1;
      else if (f.zoneSince < 0) f.zoneSince = time;
      const speed = inZone ? edgeScrollSpeed(y, time - f.zoneSince, edges) : 0;
      const seconds = f.lastTick === 0 ? 0 : Math.min(0.05, (time - f.lastTick) / 1000);
      f.lastTick = time;
      if (state !== undefined && speed !== 0 && seconds > 0) {
        const max = Math.max(0, state.contentLength - state.scrollLength);
        const next = Math.min(max, Math.max(f.floor, state.scroll + speed * seconds));
        if (next !== state.scroll) {
          list.current?.scrollToOffset({ offset: next, animated: false });
          moveTo(f.y);
        }
      }
      f.frame = requestAnimationFrame(frame);
    };
    finger.current.frame = requestAnimationFrame(frame);
  }, [list, moveTo]);

  const finish = useCallback(() => {
    cancelAnimationFrame(finger.current.frame);
    const current = drag.current;
    drag.current = null;
    if (current === null) return;
    latest.current.selection.set(endDragSelect(current), true);
  }, []);
  useEffect(() => finish, [finish]);

  const begin = useCallback(
    (startY: number, y: number) => {
      const { data: rows, keyOf: key, canCheck: can } = latest.current;
      const { order, canCheck: canCheckKey } = keyedRows(rows, key, can);
      const step = startDragSelect(currentSelection(), order, rowAt(startY), canCheckKey);
      if (step === null) return;
      drag.current = step.drag;
      dragSelectBegan();
      latest.current.selection.set(step.drag.selection);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      const scroll = list.current?.getState().scroll ?? 0;
      const floor = Math.min(scroll, latest.current.scrollFloor);
      // The edge zones start under the selection header and above the selection bar, where
      // they cover the list (spec #2404, decision 5).
      const rect = measureRectNow(frameRef.current) ?? framePlace.current;
      const covered =
        rect === undefined ? { top: 0, bottom: 0 } : coveredEdges(rect, selectionChromeEdges.get());
      finger.current = { ...finger.current, y, covered, zoneSince: -1, lastTick: 0, floor };
      moveTo(y);
      scrollFrames();
    },
    [list, rowAt, moveTo, scrollFrames],
  );

  const gesture = usePanGesture(
    useMemo(
      () => ({
        enabled: selection.selecting,
        runOnJS: true,
        minDistance: DRAG_SLOP,
        // The row under the finger loses its press (no highlight, no tap on lift) as the drag starts.
        cancelsJSResponder: true,
        onBegin: () => touchBegan(),
        onActivate: (event: { y: number; translationY: number }) =>
          begin(event.y - event.translationY, event.y),
        onUpdate: (event: { y: number }) => {
          finger.current.y = event.y;
          moveTo(event.y);
        },
        onFinalize: () => finish(),
      }),
      [selection.selecting, begin, moveTo, finish],
    ),
  );

  /** The list's frame height and place in the window, from its `onLayout`. */
  const onLayout = useCallback((event: { nativeEvent: { layout: { height: number } } }) => {
    finger.current.height = event.nativeEvent.layout.height;
    void measureRect(frameRef.current).then((rect) => {
      framePlace.current = rect;
    });
  }, []);

  /** The list header's height, from its `onLayout`: rows start under it. */
  const onHeaderLayout = useCallback((event: { nativeEvent: { layout: { height: number } } }) => {
    header.current = event.nativeEvent.layout.height;
  }, []);

  /** "Select to here" on [item]'s row (TalkBack): checks from the last checked row to it. */
  const selectTo = useCallback(
    (item: T) => {
      const { data: rows, keyOf: key, canCheck: can, selection: list } = latest.current;
      if (!list.selecting) return;
      const count = selectToHereIn({ rows, keyOf: key, canCheck: can, item, set: list.set });
      AccessibilityInfo.announceForAccessibility(strings.library.selected(count));
    },
    [strings],
  );

  return {
    gesture,
    frameRef,
    onLayout,
    onHeaderLayout,
    scrollEnabled: !selection.selecting,
    selectTo,
    selectToLabel: strings.library.selectToHere,
  };
}
