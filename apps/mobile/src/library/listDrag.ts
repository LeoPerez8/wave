import {
  MOTION_MS,
  dragInGroup,
  reorderGridShift,
  reorderGridTarget,
  reorderScrollSpeed,
  reorderTarget,
  rowWindow,
  windowRows,
  withinDragGroup,
  type RowView,
  type RowWindow,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useWindowDimensions, type LayoutChangeEvent } from "react-native";
import { usePanGesture } from "react-native-gesture-handler";
import Animated, {
  measure,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useScrollOffset,
  useSharedValue,
  type AnimatedRef,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { CELL, grid } from "@/catalog/grid";
import { afterPaint } from "@/lib/afterPaint";
import { handleHold } from "@/motion/handleHold";
import { landRows, stepAside, useSeatOffset, type SeatLanding } from "@/motion/rowSeat";

/**
 * Dragging an item of a list or a grid to a new place by its handle (a
 * playlist's songs, the Playlists list): the dragged item follows the finger,
 * the others step aside, the list scrolls near its edges, and only the rows
 * around the screen are mounted.
 */

/** How close to the top or bottom of the list the finger starts scrolling it. */
const SCROLL_ZONE = grid.row;
/** Fastest auto-scroll, in dp per frame, with the finger at the very edge. */
const SCROLL_STEP = CELL;
/** Items stepping aside for the dragged one, as rows do (`rowDrag`). */
const SHIFT_MS = MOTION_MS.rowRemoval;

/** What every item shares while one of them is dragged. */
export interface DragState {
  /** The dragged item's index, or -1. */
  readonly active: SharedValue<number>;
  /** Where it would land if dropped now. */
  readonly hover: SharedValue<number>;
  /** How far it has moved across and down, scrolling included. */
  readonly dragX: SharedValue<number>;
  readonly dragY: SharedValue<number>;
  /** The finger's travel across (0 with one column) and down since the drag began, scrolling not included. */
  readonly fingerX: SharedValue<number>;
  readonly translation: SharedValue<number>;
  readonly fingerY: SharedValue<number>;
  readonly startScroll: SharedValue<number>;
  readonly scroll: SharedValue<number>;
  /** Whether the others step aside at once rather than slide: read once for the list, not by each cell. */
  readonly reduceMotion: boolean;
}

/** Where the items sit: a cell per item, [columns] to a row. */
export interface DragCells {
  readonly columns: number;
  /** From one cell's left edge to the next one's, gutter included (more than one column). */
  readonly width: number;
  /** From one row's top to the next one's. */
  readonly height: number;
}

/** One way a cell landed: how far its place moved. */
type CellLanding = Pick<SeatLanding, "ui" | "by">;

/** What a cell calls as its item is dragged. */
export interface DragHandlers {
  readonly onDragBegin: (index: number) => void;
  /**
   * A worklet, on the UI thread: moves the item by the finger's travel, as far as its group
   * goes, finds where it would land and calls JS only when that changes (Performance rule 7).
   */
  readonly onDragMove: (dx: number, dy: number) => void;
  readonly onDrop: (canceled: boolean) => void;
  /** Hears, from a layout effect, how far a drop moved the cell that was at an index. */
  readonly onSeat: (was: number, across: CellLanding, down: CellLanding) => void;
}

export interface ListDrag {
  /** The same object for the list's life, so memoised cells skip a list's re-render. */
  readonly drag: DragState;
  /**
   * The same object while the cells keep their shape: a re-render of the list (the
   * window moving) re-renders no cell already there.
   */
  readonly handlers: DragHandlers;
  /** The list's scroll view. */
  readonly scrollRef: AnimatedRef<Animated.ScrollView>;
  /** The scroll view's own layout and content size. */
  readonly onLayout: (event: LayoutChangeEvent) => void;
  readonly onContentSizeChange: (width: number, height: number) => void;
  /** The layout of what sits above the items in the scroll view. */
  readonly onHeaderLayout: (event: LayoutChangeEvent) => void;
  /** How many drops have moved an item: the cells learn from it that one brought their new places. */
  readonly landings: number;
  /** The items to mount: the rows around the screen, and the dragged item's row. */
  readonly indices: readonly number[];
}

/** The mounted window, the layout it was worked out under, and the dragged item's row then. */
interface Shown {
  readonly scroll: number;
  readonly viewport: number;
  readonly top: number;
  readonly rows: RowWindow;
  readonly keep: number;
  /** How many of the window's rows are mounted: a screenful in the first commit, then all. */
  readonly limit: number;
}

/** Where an item dragged from [start] by (dx, dy) lands: the same choice on the UI thread and in JS. */
const dropTarget = (
  { columns, width, height }: DragCells,
  start: number,
  dx: number,
  dy: number,
  count: number,
  boundary: number,
): number => {
  "worklet";
  const target =
    columns === 1
      ? reorderTarget({ from: start, distance: dy, rowHeight: height, count })
      : reorderGridTarget({
          from: start,
          dx,
          dy,
          cellWidth: width,
          cellHeight: height,
          columns,
          count,
        });
  return withinDragGroup(start, target, boundary);
};

/**
 * The drag machinery of a list of [count] items laid out in [cells]: [move]
 * takes a drop (from, to), true once it reorders the items, which then land
 * in place in the frame the new order renders. [bottomInset] is the chrome
 * the list scrolls under, and it opens scrolled to [initialOffset], with at least [above] of the
 * window over its first item then (the status bar, the title, its head). The first [boundary] items
 * are a group of their own (0: none): a drag stops where its item's group ends. A first visit
 * draws the list twice: the rows that fit the screen, then the rest of the window once painted,
 * or at the first scroll (#2700). It never takes a few rows a frame, which re-rendered the list
 * for each (#1440, #1591).
 */
export const useListDrag = ({
  count,
  cells,
  bottomInset,
  initialOffset,
  above,
  inSight,
  boundary,
  move,
}: {
  count: number;
  cells: DragCells;
  boundary: number;
  bottomInset: number;
  initialOffset: number;
  above: number;
  /** Whether the list mounts on the screen in front, or on the one a push is opening. */
  inSight: boolean;
  move: (from: number, to: number) => boolean;
}): ListDrag => {
  const { columns, width: cellWidth } = cells;
  const rowHeight = cells.height;
  const rowCount = Math.ceil(count / columns);
  const countRef = useRef(count);
  const boundaryRef = useRef(boundary);
  const moveRef = useRef(move);
  // The item count and boundary as the UI thread reads them, and the place it last told JS of (-1 between drags).
  const itemCount = useSharedValue(count);
  const groupEnd = useSharedValue(boundary);
  const told = useSharedValue(-1);
  useLayoutEffect(() => {
    countRef.current = count;
    boundaryRef.current = boundary;
    moveRef.current = move;
    itemCount.set(count);
    groupEnd.set(boundary);
  });

  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const active = useSharedValue(-1);
  const hover = useSharedValue(-1);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const fingerX = useSharedValue(0);
  const translation = useSharedValue(0);
  const fingerY = useSharedValue(0);
  const startScroll = useSharedValue(0);
  const scrolled = useSharedValue(initialOffset);
  const reduceMotion = useReducedMotion();
  // Shared values keep their identity, so this is made once (again only if Reduce Motion changes).
  const drag: DragState = useMemo(
    () => ({
      active,
      hover,
      dragX,
      dragY,
      fingerX,
      translation,
      fingerY,
      startScroll,
      scroll: scrolled,
      reduceMotion,
    }),
    [
      active,
      hover,
      dragX,
      dragY,
      fingerX,
      translation,
      fingerY,
      startScroll,
      scrolled,
      reduceMotion,
    ],
  );
  useScrollOffset(scrollRef, drag.scroll);
  const contentHeight = useSharedValue(0);

  // Only the rows around the screen are mounted, so a long list opens as fast
  // as a short one. Until laid out, the list is assumed to fill the screen
  // with nothing above it: that mounts too many rows, never too few, so the
  // layout that follows keeps the window and renders nothing (#1591).
  const { height: screenHeight } = useWindowDimensions();
  // The latest layout, read by the scroll and layout handlers; a render reads the one `shown` kept.
  const layout = useRef({ viewport: screenHeight, top: 0 });
  const from = useRef(-1);
  // The window as of the last scroll or layout that moved it, the layout then, and the dragged
  // item's row then.
  const [shown, setShown] = useState<Shown>(() => ({
    scroll: 0,
    viewport: screenHeight,
    top: 0,
    rows: { start: 0, end: 0 },
    keep: -1,
    // A tab built before its first visit may freeze before a second commit, which would then run
    // on the tap that shows it: out of sight, everything mounts at once.
    limit: inSight
      ? Math.max(1, Math.ceil((screenHeight - above) / rowHeight))
      : Number.POSITIVE_INFINITY,
  }));
  const viewOf = useCallback(
    (scroll: number, { viewport, top }: { viewport: number; top: number }): RowView => ({
      scroll,
      viewport,
      top,
      rowHeight,
      count: rowCount,
    }),
    [rowHeight, rowCount],
  );
  // A length change applies at once; scrolling and layout move the window in `follow`.
  const rows = rowWindow(viewOf(shown.scroll, shown), shown.rows);
  // The first commit left rows of the window out: mount them once it is painted.
  const partial = rows.end - rows.start > shown.limit;
  useEffect(() => {
    if (!partial) return;
    let mounted = true;
    void afterPaint().then(() => {
      if (mounted) setShown((previous) => ({ ...previous, limit: Number.POSITIVE_INFINITY }));
    });
    return () => {
      mounted = false;
    };
  }, [partial]);
  // Moves the window to [scroll] under the latest layout, rendering only if it moved or, once
  // [scrolling], if the first commit left rows out: the list may be about to show them.
  const follow = useCallback(
    (scroll: number, scrolling = false) =>
      setShown((previous) => {
        const current = rowWindow(viewOf(previous.scroll, previous), previous.rows);
        const next = rowWindow(viewOf(scroll, layout.current), current);
        const keep = from.current < 0 ? -1 : Math.floor(from.current / columns);
        const whole = current.end - current.start <= previous.limit;
        if (next === current && (whole || !scrolling)) return previous;
        // A window that moved before the first one was whole mounts whole, whatever it left out.
        const limit = Number.POSITIVE_INFINITY;
        return { scroll, ...layout.current, rows: next, keep, limit };
      }),
    [viewOf, columns],
  );
  // Checked as the list leaves where it opened and every row scrolled; the window moves only now
  // and then.
  useAnimatedReaction(
    () => {
      const scroll = drag.scroll.get();
      return Math.abs(scroll - initialOffset) <= 1 ? -1 : Math.round(scroll / rowHeight);
    },
    (step, previous) => {
      if (previous !== null && step !== previous) scheduleOnRN(follow, drag.scroll.get(), true);
    },
    [follow, rowHeight, initialOffset],
  );
  const target = useRef(-1);
  const resetAfterRender = useRef(false);
  const [landings, setLandings] = useState(0);
  const seated = useRef<SeatLanding[]>([]);
  const dropped = useRef(-1);

  const endDrag = () => {
    const cells = seated.current;
    seated.current = [];
    scheduleOnUI(() => {
      "worklet";
      landRows(cells, { duration: reduceMotion ? 0 : SHIFT_MS });
      told.set(-1);
      active.set(-1);
      hover.set(-1);
      dragX.set(0);
      dragY.set(0);
    });
  };

  // The cells took their new places in this render, each drawn where it stood (`useDragCell`).
  useLayoutEffect(() => {
    if (!resetAfterRender.current) return;
    resetAfterRender.current = false;
    endDrag();
  });

  const landOn = (dx: number, dy: number) => {
    if (from.current < 0) return;
    const next = dropTarget(cells, from.current, dx, dy, countRef.current, boundaryRef.current);
    if (next === target.current) return;
    target.current = next;
    drag.hover.set(next);
    void Haptics.selectionAsync();
  };
  // The handlers call the latest render's functions through a ref (set below), so they keep
  // their identity, and memoised cells their gestures, until the cells change shape.
  const handlers: DragHandlers = useMemo(() => {
    const shape: DragCells = { columns, width: cellWidth, height: rowHeight };
    const landOnLatest = (dx: number, dy: number) => latest.current.landOn(dx, dy);
    return {
      onDragBegin: (index) => latest.current.onDragBegin(index),
      onDrop: (canceled) => latest.current.onDrop(canceled),
      onSeat: (was, across, down) => {
        // The dropped one takes its new place at once.
        const land = (way: CellLanding): SeatLanding => ({
          ...way,
          carried: was === dropped.current ? way.by : null,
        });
        seated.current.push(land(across), land(down));
      },
      onDragMove: (fingerX, fingerY) => {
        "worklet";
        const start = active.get();
        if (start === -1) return;
        const count = itemCount.get();
        const { dx, dy } = dragInGroup({
          from: start,
          dx: fingerX,
          dy: fingerY,
          cellWidth: shape.width,
          cellHeight: shape.height,
          columns: shape.columns,
          count,
          boundary: groupEnd.get(),
        });
        dragX.set(dx);
        dragY.set(dy);
        const next = dropTarget(shape, start, dx, dy, count, groupEnd.get());
        if (next === (told.get() === -1 ? start : told.get())) return;
        told.set(next);
        scheduleOnRN(landOnLatest, dx, dy);
      },
    };
  }, [columns, cellWidth, rowHeight, active, dragX, dragY, itemCount, groupEnd, told]);
  const { onDragMove } = handlers;

  // Near the top or bottom edge, the dragged item scrolls the list, faster the
  // closer the finger gets. It runs only while an item is dragged.
  const autoscroll = useFrameCallback(() => {
    if (drag.active.get() === -1) return;
    const box = measure(scrollRef);
    if (box === null) return;
    const step = reorderScrollSpeed({
      top: drag.fingerY.get() - box.pageY,
      rowHeight: 0,
      viewport: box.height - bottomInset,
      edge: SCROLL_ZONE,
      // Taken a frame at a time.
      maxSpeed: SCROLL_STEP,
    });
    if (step === 0) return;
    // Stopped where its group ends, the item doesn't scroll the list on without it.
    const past = drag.translation.get() + drag.scroll.get() - drag.startScroll.get();
    if ((past - drag.dragY.get()) * step > 0) return;
    const max = Math.max(0, contentHeight.get() - box.height);
    const next = Math.min(max, Math.max(0, drag.scroll.get() + step));
    if (next === drag.scroll.get()) return;
    scrollTo(scrollRef, 0, next, false);
    drag.scroll.set(next);
    onDragMove(drag.fingerX.get(), drag.translation.get() + next - drag.startScroll.get());
  }, false);

  const onDragBegin = (index: number) => {
    from.current = index;
    target.current = index;
    autoscroll.setActive(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const onDrop = (canceled: boolean) => {
    autoscroll.setActive(false);
    const moved = !canceled && from.current >= 0 && moveRef.current(from.current, target.current);
    dropped.current = from.current;
    from.current = -1;
    target.current = -1;
    if (moved) {
      resetAfterRender.current = true;
      setLandings((count) => count + 1);
    } else endDrag();
  };

  // This render's functions, which the handlers above call.
  const latest = useRef({ landOn, onDragBegin, onDrop });
  useLayoutEffect(() => {
    latest.current = { landOn, onDragBegin, onDrop };
  });

  // The dragged item's row stays mounted however far auto-scroll takes the list.
  const indices = windowRows(rows, shown.keep, shown.limit).flatMap((row) =>
    Array.from({ length: columns }, (_, column) => row * columns + column),
  );

  return {
    drag,
    scrollRef,
    onLayout: (event) => {
      layout.current = { ...layout.current, viewport: event.nativeEvent.layout.height };
      follow(drag.scroll.get());
    },
    onContentSizeChange: (_, height) => contentHeight.set(height),
    onHeaderLayout: (event) => {
      layout.current = { ...layout.current, top: event.nativeEvent.layout.height };
      follow(drag.scroll.get());
    },
    indices,
    landings,
    handlers,
  };
};

/**
 * The item at [index] of a list using `useListDrag`: its cell's style (the
 * dragged item follows the finger, on [liftedColor] if given; the others step
 * aside, back or on one place, as it passes them) and its handle's gesture,
 * off while [enabled] is false. A drop that moved it ([landings] went on) changes its place and
 * [back], how far it is drawn from that, in one render: the cell itself stays where it was, and its
 * layout transition has nothing to slide.
 */
export const useDragCell = ({
  drag,
  index,
  cells,
  enabled,
  liftedColor,
  landings,
  handlers: { onDragBegin, onDragMove, onDrop, onSeat },
}: {
  drag: DragState;
  index: number;
  cells: DragCells;
  enabled: boolean;
  liftedColor: string | undefined;
  landings: number;
  handlers: DragHandlers;
}) => {
  const {
    active,
    hover,
    dragX,
    dragY,
    fingerX,
    translation,
    fingerY,
    startScroll,
    scroll,
    reduceMotion,
  } = drag;
  const { columns, width, height } = cells;

  const [seat, setSeat] = useState({ index, landings, x: 0, y: 0 });
  let back = seat;
  if (seat.index !== index || seat.landings !== landings) {
    const landed = seat.landings !== landings;
    back = {
      index,
      landings,
      x: seat.x + (landed ? ((index % columns) - (seat.index % columns)) * width : 0),
      y:
        seat.y +
        (landed ? (Math.floor(index / columns) - Math.floor(seat.index / columns)) * height : 0),
    };
    setSeat(back);
  }
  const acrossSeat = useSeatOffset();
  const downSeat = useSeatOffset();
  const seated = useRef(back);
  useLayoutEffect(() => {
    const { index: was, x, y } = seated.current;
    seated.current = back;
    if (x === back.x && y === back.y) return;
    onSeat(was, { ui: acrossSeat, by: back.x - x }, { ui: downSeat, by: back.y - y });
  }, [back, acrossSeat, downSeat, onSeat]);

  // Other items make way for the dragged one.
  useAnimatedReaction(
    () => {
      const from = active.get();
      if (from === -1) return { x: 0, y: 0 };
      return reorderGridShift({ index, from, to: hover.get(), columns });
    },
    (next, previous) => {
      if (previous !== null && next.x === previous.x && next.y === previous.y) return;
      const glide = reduceMotion ? undefined : { duration: SHIFT_MS };
      stepAside(acrossSeat, next.x * width, glide);
      stepAside(downSeat, next.y * height, glide);
    },
    [index, columns, width, height, reduceMotion],
  );

  const style = useAnimatedStyle(() => {
    const dragged = active.get() === index;
    return {
      zIndex: dragged ? 1 : 0,
      backgroundColor: dragged && liftedColor !== undefined ? liftedColor : "transparent",
      transform: [
        {
          translateX: dragged ? acrossSeat.rest.get() + dragX.get() : acrossSeat.offset.get(),
        },
        { translateY: dragged ? downSeat.rest.get() + dragY.get() : downSeat.offset.get() },
      ],
    };
  });

  const grip = usePanGesture({
    activateAfterLongPress: handleHold.activateAfterLongPress,
    minDistance: handleHold.minDistance,
    enabled,
    onActivate: (event) => {
      "worklet";
      startScroll.set(scroll.get());
      translation.set(0);
      fingerX.set(0);
      dragX.set(0);
      dragY.set(0);
      fingerY.set(event.absoluteY);
      hover.set(index);
      active.set(index);
      scheduleOnRN(onDragBegin, index);
    },
    onUpdate: (event) => {
      "worklet";
      translation.set(event.translationY);
      fingerY.set(event.absoluteY);
      fingerX.set(columns > 1 ? event.translationX : 0);
      onDragMove(fingerX.get(), event.translationY + scroll.get() - startScroll.get());
    },
    onDeactivate: (event) => {
      "worklet";
      scheduleOnRN(onDrop, event.canceled);
    },
  });

  return { style, grip, back };
};
