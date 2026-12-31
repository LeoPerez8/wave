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
import {
  scrollTo,
  useFrameCallback,
  useSharedValue,
  type AnimatedRef,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { grid } from "@/catalog/grid";
import { useLocalisation } from "@/localisation/localisation";
import { handleHold } from "@/motion/handleHold";
import { measureRect, measureRectNow } from "@/motion/measureRect";

import { keyedRows } from "./dragRows";
import { selectToHereIn } from "./selectToHere";
import { currentSelection, dragSelectBegan, touchBegan } from "./selection";
import { selectionChromeEdges } from "./selectionChromeEdges";
import type { ListSelection } from "./useListSelection";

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
  /**
   * The list's scroll view and its offset on the UI thread (`useListScroll`, `useRowDrag`): with
   * them the edge auto-scroll runs there (#2415), scrolling every frame with `scrollTo` and
   * telling JS only when another row comes under the finger. Without, it runs on JS.
   */
  readonly scroll?:
    | {
        // oxlint-disable-next-line typescript/no-explicit-any -- any scroll view's animated ref
        readonly scrollRef: AnimatedRef<any>;
        readonly scroll: SharedValue<number>;
      }
    | undefined;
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
 * Moving before the hold scrolls normally. Once the hold wins, only the edges auto-scroll.
 * The row under the finger keeps no press: the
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
  scroll,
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

  /**
   * The row under [y] (the finger's place in the list's frame), clamped to the list. [offset]:
   * the list's scroll when the UI thread has just moved it (the list's own state hears later).
   */
  const rowAt = useCallback(
    (y: number, offset?: number): number => {
      const state = list.current?.getState();
      const count = latest.current.data.length;
      if (state === undefined || count === 0) return -1;
      // The list's rows sit under its header: their positions count from its end.
      const at = (offset ?? state.scroll) + y - header.current;
      let low = 0;
      let high = count - 1;
      while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (state.positionAtIndex(middle) <= at) low = middle;
        else high = middle - 1;
      }
      return low;
    },
    [list.current],
  );

  const moveTo = useCallback(
    (y: number, offset?: number) => {
      const current = drag.current;
      if (current === null) return;
      const step = dragSelectTo(current, rowAt(y, offset));
      if (step.changed.length === 0) return;
      drag.current = step.drag;
      latest.current.selection.set(step.drag.selection);
    },
    [rowAt],
  );

  // The edge auto-scroll on the UI thread, given the list's scroll view (#2415): the finger, the
  // list's frame and its scroll range as of the drag's start, and the row step JS last heard of.
  const dragging = useSharedValue(false);
  const fingerY = useSharedValue(0);
  const frameHeight = useSharedValue(0);
  const edgeTop = useSharedValue(0);
  const edgeBottom = useSharedValue(0);
  const lowest = useSharedValue(0);
  const highest = useSharedValue(0);
  const zoneSince = useSharedValue(-1);
  const toldStep = useSharedValue(0);
  const toldFinger = useSharedValue(0);
  const row = grid.row;
  const scrollOffset = scroll?.scroll;
  const moveToFinger = useCallback(
    (y: number, offset?: number) => {
      finger.current.y = y;
      moveTo(y, offset);
    },
    [moveTo],
  );
  const uiScroll = useFrameCallback((frame) => {
    if (scroll === undefined || !dragging.get()) return;
    const top = edgeTop.get();
    const edges = { height: frameHeight.get() - top - edgeBottom.get(), row };
    const y = fingerY.get() - top;
    if (edgeScrollSpeed(y, 0, edges) === 0) {
      zoneSince.set(-1);
      return;
    }
    if (zoneSince.get() < 0) zoneSince.set(frame.timestamp);
    const speed = edgeScrollSpeed(y, frame.timestamp - zoneSince.get(), edges);
    const seconds = Math.min(0.1, (frame.timeSincePreviousFrame ?? 0) / 1000);
    const now = scroll.scroll.get();
    const next = Math.min(highest.get(), Math.max(lowest.get(), now + speed * seconds));
    if (next === now) return;
    scrollTo(scroll.scrollRef, 0, next, false);
    scroll.scroll.set(next);
    // JS hears only of a new row under the finger, not of every frame.
    const step = Math.round(next / row);
    if (step === toldStep.get()) return;
    toldStep.set(step);
    scheduleOnRN(moveToFinger, fingerY.get(), next);
  }, false);

  // The edge auto-scroll on JS, for a list without its scroll view: one frame callback while a
  // drag-select runs.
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
          void list.current?.scrollToOffset({ offset: next, animated: false });
          moveTo(f.y);
        }
      }
      f.frame = requestAnimationFrame(frame);
    };
    finger.current.frame = requestAnimationFrame(frame);
  }, [list.current, moveTo]);

  const finish = useCallback(
    (y?: number, offset?: number, canceled = false) => {
      cancelAnimationFrame(finger.current.frame);
      dragging.set(false);
      uiScroll.setActive(false);
      const current = drag.current;
      if (current === null) return;
      // The lift's row, at the list's final offset, even when JS hears of it late.
      if (!canceled && y !== undefined) {
        finger.current.y = y;
        moveTo(y, offset);
      }
      const ended = drag.current ?? current;
      drag.current = null;
      latest.current.selection.set(endDragSelect(ended), true);
    },
    [dragging, uiScroll, moveTo],
  );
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
      const scrollAt = list.current?.getState().scroll ?? 0;
      const floor = Math.min(scrollAt, latest.current.scrollFloor);
      // The edge zones start under the selection header and above the selection bar, where
      // they cover the list (spec #2404, decision 5).
      const rect = measureRectNow(frameRef.current) ?? framePlace.current;
      const covered =
        rect === undefined ? { top: 0, bottom: 0 } : coveredEdges(rect, selectionChromeEdges.get());
      finger.current = { ...finger.current, y, covered, zoneSince: -1, lastTick: 0, floor };
      toldFinger.set(Math.floor(y / row));
      moveTo(y);
      if (scroll === undefined) {
        scrollFrames();
        return;
      }
      const state = list.current?.getState();
      fingerY.set(y);
      frameHeight.set(finger.current.height);
      edgeTop.set(covered.top);
      edgeBottom.set(covered.bottom);
      lowest.set(floor);
      highest.set(state === undefined ? 0 : Math.max(0, state.contentLength - state.scrollLength));
      zoneSince.set(-1);
      toldStep.set(Math.round(scrollAt / grid.row));
      dragging.set(true);
      uiScroll.setActive(true);
    },
    [
      list.current,
      rowAt,
      moveTo,
      scrollFrames,
      scroll,
      toldFinger,
      row,
      fingerY,
      frameHeight,
      edgeTop,
      edgeBottom,
      lowest,
      highest,
      zoneSince,
      toldStep,
      dragging,
      uiScroll,
    ],
  );

  const gesture = usePanGesture(
    useMemo(
      () => ({
        enabled: selection.selecting,
        activateAfterLongPress: 350,
        // As on a reorder handle, distance must never activate the pan during the hold.
        minDistance: handleHold.minDistance,
        // The row under the finger loses its press (no highlight, no tap on lift) as the drag starts.
        cancelsJSResponder: true,
        onBegin: () => {
          "worklet";
          scheduleOnRN(touchBegan);
        },
        onActivate: (event: { y: number; translationY: number }) => {
          "worklet";
          scheduleOnRN(begin, event.y - event.translationY, event.y);
        },
        onUpdate: (event: { y: number }) => {
          "worklet";
          fingerY.set(event.y);
          const step = Math.floor(event.y / row);
          if (step === toldFinger.get()) return;
          toldFinger.set(step);
          scheduleOnRN(
            moveToFinger,
            event.y,
            scrollOffset === undefined ? undefined : scrollOffset.get(),
          );
        },
        onFinalize: (event: { canceled?: boolean }) => {
          "worklet";
          // Stop the UI-thread edge scroll at the lift, before JS can run.
          dragging.set(false);
          scheduleOnRN(
            finish,
            fingerY.get(),
            scrollOffset === undefined ? undefined : scrollOffset.get(),
            event?.canceled === true,
          );
        },
      }),
      [
        selection.selecting,
        begin,
        moveToFinger,
        finish,
        fingerY,
        toldFinger,
        row,
        dragging,
        scrollOffset,
      ],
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
    selectTo,
    selectToLabel: strings.library.selectToHere,
  };
}
