import type { LegendListRef } from "@legendapp/list/react-native";
import {
  dragSelectTo,
  edgeScrollSpeed,
  endDragSelect,
  startDragSelect,
  type DragSelect,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { usePanGesture } from "react-native-gesture-handler";

import { grid } from "@/catalog/grid";

import { currentSelection } from "./selection";
import type { ListSelection } from "./useListSelection";

/** How far the finger travels before a press on a row becomes a drag-select (a tap stays a tap). */
const DRAG_SLOP = 8;
/** Each edge zone: the larger of a row and 12.5% of the list (androidx selection's ratio). */
const zoneOf = (height: number): number => Math.max(grid.row, height * 0.125);
/** Auto-scroll at the very edge once ramped up, in dp per second: about 16 rows a second. */
const MAX_SPEED = grid.row * 16;
/** Haptics no closer than this, so a fast auto-scroll ticks instead of buzzing. */
const HAPTIC_GAP_MS = 28;

export interface DragSelectOptions<T> {
  readonly list: RefObject<LegendListRef | null>;
  /** The rows as the list shows them now (after its sort and its search). */
  readonly data: readonly T[];
  /** A row's selection key. */
  readonly keyOf: (item: T) => string;
  /** False for rows that can't be checked (an unavailable entry); passed over. */
  readonly canCheck?: ((item: T) => boolean) | undefined;
  readonly selection: ListSelection<T>;
  /**
   * What covers the list's edges (the selection header over its top, the selection bar over its
   * bottom): the auto-scroll zones start inside them.
   */
  readonly covered: { readonly top: number; readonly bottom: number };
}

/**
 * Drag-select (A3), a photo gallery's: while the list is selecting, a finger dragged over its
 * rows checks (or, starting on a checked row, unchecks) every row between where it started and
 * where it is; moving back returns rows to how they were. Held near the top or bottom edge, the
 * list scrolls by itself, faster the closer to the edge and the longer it's held, and the rows
 * passing under the finger keep changing. A light haptic plays per row changed.
 *
 * The list itself doesn't scroll by touch while selecting (`scrollEnabled` false): only through
 * the A–Z spine and this auto-scroll. Core decides which rows change (`dragSelectTo`) and how
 * fast the edge scrolls (`edgeScrollSpeed`); this owns the gesture.
 */
export function useDragSelect<T>({
  list,
  data,
  keyOf,
  canCheck,
  selection,
  covered,
}: DragSelectOptions<T>) {
  const latest = useRef({ data, keyOf, canCheck, selection, covered });
  useLayoutEffect(() => {
    latest.current = { data, keyOf, canCheck, selection, covered };
  });
  const drag = useRef<DragSelect<string> | null>(null);
  const header = useRef(0);
  const finger = useRef({ y: 0, height: 0, zoneSince: -1, frame: 0, lastTick: 0, haptic: 0 });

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

  const tick = useCallback((changed: number) => {
    if (changed === 0) return;
    const now = performance.now();
    if (now - finger.current.haptic < HAPTIC_GAP_MS) return;
    finger.current.haptic = now;
    void Haptics.selectionAsync();
  }, []);

  const moveTo = useCallback(
    (y: number) => {
      const current = drag.current;
      if (current === null) return;
      const step = dragSelectTo(current, rowAt(y));
      if (step.changed.length === 0) return;
      drag.current = step.drag;
      latest.current.selection.set(step.drag.selection);
      tick(step.changed.length);
    },
    [rowAt, tick],
  );

  // The edge auto-scroll: one frame callback while a drag-select runs.
  const scrollFrames = useCallback(() => {
    const frame = (time: number): void => {
      if (drag.current === null) return;
      const state = list.current?.getState();
      const f = finger.current;
      const { top, bottom } = latest.current.covered;
      const visible = f.height - top - bottom;
      const y = f.y - top;
      const zone = zoneOf(visible);
      const inZone = y < zone || y > visible - zone;
      if (!inZone) f.zoneSince = -1;
      else if (f.zoneSince < 0) f.zoneSince = time;
      const speed = inZone
        ? edgeScrollSpeed(y, time - f.zoneSince, { height: visible, zone, maxSpeed: MAX_SPEED })
        : 0;
      const seconds = f.lastTick === 0 ? 0 : Math.min(0.05, (time - f.lastTick) / 1000);
      f.lastTick = time;
      if (state !== undefined && speed !== 0 && seconds > 0) {
        const max = Math.max(0, state.contentLength - state.scrollLength);
        const next = Math.min(max, Math.max(0, state.scroll + speed * seconds));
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
    if (current !== null) latest.current.selection.set(endDragSelect(current), true);
  }, []);
  useEffect(() => finish, [finish]);

  const begin = useCallback(
    (startY: number, y: number) => {
      const { data: rows, keyOf: key, canCheck: can } = latest.current;
      const from = rowAt(startY);
      const order = rows.map(key);
      const items = new Map(rows.map((item) => [key(item), item]));
      const step = startDragSelect(
        currentSelection(),
        order,
        from,
        can === undefined ? undefined : (k: string) => can(items.get(k)!),
      );
      if (step === null) return;
      drag.current = step.drag;
      latest.current.selection.set(step.drag.selection);
      tick(step.changed.length);
      finger.current = { ...finger.current, y, zoneSince: -1, lastTick: 0 };
      moveTo(y);
      scrollFrames();
    },
    [rowAt, tick, moveTo, scrollFrames],
  );

  const gesture = usePanGesture(
    useMemo(
      () => ({
        enabled: selection.selecting,
        runOnJS: true,
        minDistance: DRAG_SLOP,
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

  /** The list's frame height, from its `onLayout`. */
  const onLayout = useCallback((event: { nativeEvent: { layout: { height: number } } }) => {
    finger.current.height = event.nativeEvent.layout.height;
  }, []);

  /** The list header's height, from its `onLayout`: rows start under it. */
  const onHeaderLayout = useCallback((event: { nativeEvent: { layout: { height: number } } }) => {
    header.current = event.nativeEvent.layout.height;
  }, []);

  return { gesture, onLayout, onHeaderLayout, scrollEnabled: !selection.selecting };
}
