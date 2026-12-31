import {
  reorderLanding,
  reorderScrollSpeed,
  reorderShift,
  reorderSlot,
  reorderSlotTarget,
  reorderSlotTop,
  MOTION_MS,
  type ReorderHeading,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type RefObject,
} from "react";
import { usePanGesture } from "react-native-gesture-handler";
import {
  scrollTo,
  useAnimatedReaction,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { easeOutExpo } from "@/motion/easeOutExpo";
import { grid } from "@/catalog/grid";
import { liftedTop } from "@/catalog/liftedRow";
import { useListScroll } from "@/lib/useListScroll";
import { holdRows, type MovingList } from "@/library/listJump";
import { handleHold } from "@/motion/handleHold";
import { landRows, seatRow, stepAside, useRowSeat, type RowSeat } from "@/motion/rowSeat";
import { perfCount } from "@/perf/perf";

/**
 * Dragging a row of a recycled list by its handle (Up Next, a playlist's
 * songs), on the UI thread.
 *
 * The finger, the lifted row, the rows stepping aside and the edge auto-scroll
 * all run there, so they keep up while JavaScript is busy (an import, a
 * render). JavaScript hears only what it acts on: a drag starting (the lifted
 * copy, a haptic), the drop target changing (a haptic) and the drop landing
 * (the move). Each is one call, not one per movement.
 */

/** Distance from the list's top or bottom edge where a dragged row starts scrolling it, in dp. */
const AUTOSCROLL_EDGE = grid.row;
/** Auto-scroll speed at the very edge, in dp per second. */
const AUTOSCROLL_SPEED = grid.row * 12;

/** Rows stepping aside. Like every `withTiming`, it jumps under the system's reduce-motion setting. */
const STEP_ASIDE = { duration: MOTION_MS.rowRemoval, easing: easeOutExpo };
/** The dropped row settling into its slot. */
const SETTLE = { duration: 120, easing: easeOutExpo };

/**
 * The live drag, on the UI thread. Places are slots (Core's `reorderSlot`): the rows' indexes,
 * counting the heading between them, when there is one.
 */
type Session = {
  readonly key: string;
  /** The row's top when the drag started: the finger's travel is counted from there. */
  readonly start: number;
  readonly startScroll: number;
  /** The finger's translation when the drag started (later than the touch when it waited for a drop to land). */
  readonly base: number;
  /** The dragged entry's slot in the list on screen; moves if the queue changes under the drag. */
  readonly from: number;
  /** Where it would land if dropped now. */
  readonly to: number;
};

/**
 * What the rows stand aside for. Live while a drag or its drop is on screen:
 * rows glide to their places. At rest (`from` -1) once a drop has landed and
 * its new order rendered. In between, JavaScript places them for the new order.
 */
type Aside = { readonly from: number; readonly to: number; readonly live: boolean };

const AT_REST: Aside = { from: -1, to: -1, live: false };

/** Marks a drop as landing: JavaScript places the rows for the new order from here. */
const settle = (aside: SharedValue<Aside>): void => {
  "worklet";
  const current = aside.get();
  if (current.live) aside.set({ ...current, live: false });
};

/** Ends a drop: the next drag can start. */
const rest = (aside: SharedValue<Aside>, lifted: SharedValue<string | null>): void => {
  "worklet";
  aside.set(AT_REST);
  lifted.set(null);
};

/** Drops a live drag on the spot, with no move and no settling: the list went out of sight. */
const cancelDrag = (
  session: SharedValue<Session | null>,
  aside: SharedValue<Aside>,
  lifted: SharedValue<string | null>,
  waiting: SharedValue<string | null>,
  translation: SharedValue<number>,
): void => {
  "worklet";
  waiting.set(null);
  if (session.get() === null) return;
  session.set(null);
  translation.set(0);
  rest(aside, lifted);
};

/** A drop JavaScript has taken, until the list has rendered after it. */
type Landing = {
  readonly key: string;
  /** How far the row was carried from its place, in dp. */
  readonly carried: number;
};

/** Where the rows and the heading between them stand in an order, in dp from the first row. */
const placesIn = (keys: readonly string[], rowHeight: number, heading: ReorderHeading | null) => ({
  heading: heading === null ? null : heading.at * rowHeight,
  rowOf: (key: string): number | null => {
    const index = keys.indexOf(key);
    if (index === -1) return null;
    const slot = reorderSlot(index, heading);
    return reorderSlotTop({ from: slot, to: slot, rowHeight, heading });
  },
});

/** How a mounted row is moved without a render of its own. */
type PlacedRow = { readonly seat: RowSeat; readonly place: (index: number) => void };

/** The dragged row, for the lifted copy and the rows' looks (a re-render on start and on landing). */
type Drag = { readonly key: string };

/** What a row needs to be dragged and to step aside. */
export type DragRows = {
  /** Every row's height as drawn (`twoLineRowHeight`). */
  readonly rowHeight: number;
  readonly session: SharedValue<Session | null>;
  readonly aside: SharedValue<Aside>;
  /** The heading between the rows. */
  readonly heading: SharedValue<ReorderHeading | null>;
  readonly lifted: SharedValue<string | null>;
  readonly liftedY: SharedValue<number>;
  readonly translation: SharedValue<number>;
  readonly waiting: SharedValue<string | null>;
  readonly begin: (key: string, index: number, base: number) => void;
  readonly move: (translationY: number) => void;
  readonly drop: (canceled: boolean) => void;
  readonly retarget: () => void;
  /**
   * Hands the list a mounted row's seat and how to move it to a new index (#1441): when [keys]
   * change, the list moves each row whose place changed, so a row needn't render again only for
   * its index.
   * Returns the call that lets it go.
   */
  readonly placeRow: (key: string, row: PlacedRow) => () => void;
  /** Told that the row a finger may be dragging is no longer mounted. */
  readonly unmounted: (key: string) => void;
};

/**
 * The list's side of the drag. [keys] are the draggable rows' keys in order, each
 * [rowHeight] tall as drawn; [onDrop] hears a drop that moved one (its key, from, to). The first of them
 * starts [lead] into the list's content (a head, or History and the sticky
 * bar above Up Next), and a bar [bar] tall stays over the list's top while
 * the rows scroll under it. [keepLifted] keeps the lifted row inside the
 * list, below the bar or the first row's slot (Up Next); otherwise it follows
 * the finger over the head. Auto-scroll goes no higher than [scrollFloor]
 * (the list's own scroll) and the list opens at [initialScroll]. [counter]
 * names the perf counters (`<counter>.start`, `.target`, `.end`). A heading [headingHeight] tall
 * stands over the row at [headingAt] (0: none), and steps aside as a row does; [onDrop] hears
 * whether a row landed [below] it. [landsUnder] lets a row from above land right under it.
 * [list] is the Legend List itself: a drop lands with its cells' transitions held.
 */
export function useRowDrag({
  list,
  keys,
  rowHeight,
  bottomInset,
  lead,
  bar = 0,
  keepLifted = false,
  scrollFloor,
  initialScroll,
  counter,
  headingAt = 0,
  headingHeight = 0,
  landsUnder = true,
  onDrop: dropped,
}: {
  list: RefObject<MovingList | null>;
  keys: readonly string[];
  rowHeight: number;
  bottomInset: number;
  lead: number;
  bar?: number;
  keepLifted?: boolean;
  scrollFloor: number;
  initialScroll: number;
  counter: string;
  headingAt?: number;
  headingHeight?: number;
  landsUnder?: boolean;
  onDrop: (key: string, from: number, to: number, below: boolean) => void;
}) {
  // The list's scroll, and the rows' (counted from the first row), which the drag works in.
  const { scrollRef, scroll: listScroll } = useListScroll(initialScroll);
  // The scroll Legend List places its sticky headings by (its `sharedValues`). A value of its own,
  // since the list also writes to it as it mounts, before it knows where it opened.
  const stickyScroll = useSharedValue(initialScroll);
  const leadAt = useSharedValue(lead);
  const floorAt = useSharedValue(scrollFloor);
  const height = useSharedValue(0);
  const count = useSharedValue(keys.length);
  const headingRoom = headingAt > 0 ? headingHeight : 0;
  const rowsExtent = keys.length * rowHeight + headingRoom + bottomInset;
  const extent = useSharedValue(rowsExtent);
  const heading = useSharedValue<ReorderHeading | null>(
    headingAt > 0 ? { at: headingAt, height: headingHeight } : null,
  );
  const headingSeat = useRowSeat();
  useLayoutEffect(() => {
    count.set(keys.length);
    extent.set(rowsExtent);
    leadAt.set(lead);
    floorAt.set(scrollFloor);
  }, [count, extent, leadAt, floorAt, keys.length, rowsExtent, lead, scrollFloor]);
  useLayoutEffect(() => {
    heading.set(headingAt > 0 ? { at: headingAt, height: headingHeight } : null);
  }, [heading, headingAt, headingHeight]);
  const scrolled = useCallback(() => {
    "worklet";
    return listScroll.get() - leadAt.get();
  }, [listScroll, leadAt]);
  // The top of the list a lifted row stays under: the bar, or Up Next's first slot below it.
  const floor = useCallback(() => {
    "worklet";
    return keepLifted ? Math.max(bar, -scrolled()) : null;
  }, [keepLifted, bar, scrolled]);

  const session = useSharedValue<Session | null>(null);
  const aside = useSharedValue<Aside>(AT_REST);
  // The finger's travel since the drag started; animates the drop into its slot.
  const translation = useSharedValue(0);
  // The lifted row's top on screen when the drag started.
  const anchor = useSharedValue(0);
  // The row a drag lifted, from the start until its drop has landed, and its
  // top in the list's content (the row follows the finger itself until
  // JavaScript has drawn the lifted copy over it).
  const lifted = useSharedValue<string | null>(null);
  const liftedY = useSharedValue(0);
  // A handle touched while a drop was landing: its drag starts once it has.
  const waiting = useSharedValue<string | null>(null);

  const [drag, setDrag] = useState<Drag | null>(null);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  // Mounted rows by key.
  const placed = useRef(new Map<string, PlacedRow>());
  const landing = useRef<Landing | null>(null);
  const keysNow = useRef(keys);
  const droppedNow = useRef(dropped);
  useLayoutEffect(() => {
    keysNow.current = keys;
    droppedNow.current = dropped;
  });

  const onTarget = useCallback(() => {
    perfCount(`${counter}.target`);
    void Haptics.selectionAsync();
  }, [counter]);

  const onDrop = useCallback(
    (key: string, carried: number, from: number, to: number, below: boolean, moved: boolean) => {
      perfCount(`${counter}.end`);
      scheduleOnUI(settle, aside);
      const land = () => {
        landing.current = { key, carried };
        setDrag(null);
        rerender();
        if (moved) droppedNow.current(key, from, to, below);
      };
      // A cell with a transition takes its new place later than the rest of its commit does.
      if (moved && list.current !== null) holdRows(list.current, land);
      else land();
    },
    [aside, counter, list],
  );

  const drop = useCallback(
    (canceled: boolean) => {
      "worklet";
      const current = session.get();
      if (current === null) return;
      session.set(null);
      const { key, from } = current;
      const to = canceled ? from : current.to;
      if (to !== current.to) aside.set({ from, to, live: true });
      // The lifted row settles into the gap it was dropped on, then the drop lands.
      const slot = reorderSlotTop({ from, to, rowHeight, heading: heading.get() });
      const carried = slot - reorderSlotTop({ from, to: from, rowHeight, heading: heading.get() });
      const start = reorderLanding({ from, to: from, heading: heading.get() });
      const landed = reorderLanding({ from, to, heading: heading.get() });
      liftedY.set(withTiming(slot, SETTLE));
      translation.set(
        withTiming(slot - scrolled() - anchor.get(), SETTLE, () => {
          scheduleOnRN(onDrop, key, carried, start.index, landed.index, landed.below, to !== from);
        }),
      );
    },
    [session, aside, heading, liftedY, translation, scrolled, anchor, onDrop, rowHeight],
  );

  // The dragged row left the list (it started playing, or was removed): its drag ends where it began.
  const abandon = useCallback(
    (key: string) => {
      scheduleOnUI(() => {
        "worklet";
        if (session.get()?.key === key) drop(true);
      });
    },
    [session, drop],
  );

  const onBegin = useCallback(
    (key: string) => {
      perfCount(`${counter}.start`);
      if (!keysNow.current.includes(key)) {
        abandon(key);
        return;
      }
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setDrag({ key });
    },
    [abandon, counter],
  );

  const follow = useCallback(() => {
    "worklet";
    liftedY.set(
      liftedTop(anchor.get() + translation.get(), height.get(), floor(), rowHeight) + scrolled(),
    );
  }, [liftedY, anchor, translation, height, scrolled, floor, rowHeight]);

  const retarget = useCallback(() => {
    "worklet";
    const current = session.get();
    if (current === null) return;
    const to = reorderSlotTarget({
      top: current.start + translation.get() + scrolled() - current.startScroll,
      from: current.from,
      rowHeight,
      count: count.get(),
      heading: heading.get(),
      landsUnder,
    });
    if (to === current.to) return;
    session.set({ ...current, to });
    aside.set({ from: current.from, to, live: true });
    scheduleOnRN(onTarget);
  }, [session, translation, scrolled, count, heading, landsUnder, aside, onTarget, rowHeight]);

  const begin = useCallback(
    (key: string, index: number, base: number) => {
      "worklet";
      const at = scrolled();
      const slot = reorderSlot(index, heading.get());
      const top = reorderSlotTop({ from: slot, to: slot, rowHeight, heading: heading.get() });
      session.set({ key, start: top, startScroll: at, base, from: slot, to: slot });
      aside.set({ from: slot, to: slot, live: true });
      translation.set(0);
      anchor.set(top - at);
      lifted.set(key);
      liftedY.set(top);
      waiting.set(null);
      scheduleOnRN(onBegin, key);
    },
    [
      scrolled,
      session,
      aside,
      heading,
      translation,
      anchor,
      lifted,
      liftedY,
      waiting,
      onBegin,
      rowHeight,
    ],
  );

  const move = useCallback(
    (translationY: number) => {
      "worklet";
      const current = session.get();
      if (current === null) return;
      translation.set(translationY - current.base);
      follow();
      retarget();
    },
    [session, translation, follow, retarget],
  );

  // Near the list's top or bottom edge the lifted row scrolls it, faster the further in.
  const autoscroll = useFrameCallback((frame) => {
    if (session.get() === null) return;
    // Counted below the sticky bar, which covers the list's top edge.
    const speed = reorderScrollSpeed({
      top: anchor.get() + translation.get() - bar,
      rowHeight,
      viewport: height.get() - bar,
      edge: AUTOSCROLL_EDGE,
      maxSpeed: AUTOSCROLL_SPEED,
    });
    if (speed === 0) return;
    const seconds = (frame.timeSincePreviousFrame ?? 0) / 1000;
    const max = Math.max(0, extent.get() - height.get());
    const now = scrolled();
    // It scrolls no higher than its floor (the start of Up Next: History stays out of sight).
    const lowest = floorAt.get() - leadAt.get();
    const next = Math.min(max, Math.max(Math.min(lowest, now), now + speed * seconds));
    if (next === now) return;
    scrollTo(scrollRef, 0, next + leadAt.get(), false);
    listScroll.set(next + leadAt.get());
    // Set here, a sticky heading moves in the same frame as the rows. Fabric runs the scroll inside
    // a mount batch, and what its scroll event moves waits for the next one: the heading rode up
    // with the rows and jumped back at every step.
    stickyScroll.set(next + leadAt.get());
    follow();
    retarget();
  }, false);
  // Only while a row is lifted, so an idle Queue doesn't run a callback every frame.
  useEffect(() => {
    autoscroll.setActive(drag !== null);
  }, [autoscroll, drag]);

  // A queue that grew or shrank under the drag moves where the row would land.
  useAnimatedReaction(
    () => count.get(),
    (now, before) => {
      if (before !== null && now !== before) retarget();
    },
  );

  // The heading glides aside as a row does.
  const { ui: headingUi } = headingSeat;
  useAnimatedReaction(
    () => {
      const current = aside.get();
      const at = heading.get()?.at;
      return current.live && at !== undefined
        ? reorderShift({ index: at, from: current.from, to: current.to })
        : null;
    },
    (shift, before) => {
      if (shift === null || shift === before) return;
      stepAside(headingUi, shift * rowHeight, STEP_ASIDE);
    },
  );

  // The render a drop landed in, whatever order it brought: each row is drawn back by as much as
  // its place moved, in the commit that moves it, and the next drag can start.
  const before = useRef({ keys, headingAt, headingRoom, rowHeight });
  const freeCells = useCallback(() => list.current?.holdItemTransitions?.(0), [list]);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = { keys, headingAt, headingRoom, rowHeight };
    const drop = landing.current;
    if (drop === null) return;
    landing.current = null;
    const places = (order: typeof was) =>
      placesIn(
        order.keys,
        order.rowHeight,
        order.headingAt > 0 ? { at: order.headingAt, height: order.headingRoom } : null,
      );
    const old = places(was);
    const now = places(before.current);
    const moved = (from: number | null, to: number | null) =>
      from === null || to === null ? 0 : to - from;
    const rows = Array.from(placed.current, ([key, { seat }]) =>
      seatRow(seat, moved(old.rowOf(key), now.rowOf(key)), key === drop.key ? drop.carried : null),
    );
    rows.push(seatRow(headingSeat, moved(old.heading, now.heading)));
    scheduleOnUI(() => {
      "worklet";
      landRows(rows, STEP_ASIDE);
      rest(aside, lifted);
      // By now the commit has handed over its moves.
      scheduleOnRN(freeCells);
    });
  });

  // The dragged row left the list under the drag.
  useLayoutEffect(() => {
    if (drag !== null && !keys.includes(drag.key)) abandon(drag.key);
  }, [drag, keys, abandon]);

  // The list went out of sight under a drag (the Queue's player view or a
  // closing sheet took over; hidden, its effects and gestures are torn down):
  // the drag ends where it began, with no move, and the list shows again at rest.
  useLayoutEffect(
    () => () => {
      scheduleOnUI(cancelDrag, session, aside, lifted, waiting, translation);
      scheduleOnUI(stepAside, headingUi, 0);
      setDrag(null);
    },
    [session, aside, lifted, waiting, translation, headingUi],
  );

  // Its row went while the song stayed (another order drew it anew, `useOrderFade`): no gesture is
  // left to end the drag, so it ends here, with no move.
  const letGo = useCallback(
    (key: string) => {
      // A song that left the list ends its drag as it began (`abandon`).
      if (!keysNow.current.includes(key)) return;
      scheduleOnUI(() => {
        "worklet";
        if (session.get()?.key === key || waiting.get() === key)
          cancelDrag(session, aside, lifted, waiting, translation);
      });
      scheduleOnUI(stepAside, headingUi, 0);
      setDrag((current) => (current?.key === key ? null : current));
    },
    [session, aside, lifted, waiting, translation, headingUi],
  );
  const unmounted = useCallback(
    (key: string) =>
      scheduleOnUI(() => {
        "worklet";
        if (session.get()?.key === key || waiting.get() === key) scheduleOnRN(letGo, key);
      }),
    [session, waiting, letGo],
  );

  const placeRow = useCallback((key: string, row: PlacedRow) => {
    const rowsByKey = placed.current;
    rowsByKey.set(key, row);
    return () => {
      if (rowsByKey.get(key) === row) rowsByKey.delete(key);
    };
  }, []);
  // The order changed (a song played, one removed, a drop landed): each mounted row learns its
  // new index on the UI thread, without a render of its own.
  useLayoutEffect(() => {
    keys.forEach((key, index) => placed.current.get(key)?.place(index));
  }, [keys]);

  const rowDrag = useMemo<DragRows>(
    () => ({
      rowHeight,
      session,
      aside,
      heading,
      lifted,
      liftedY,
      translation,
      waiting,
      begin,
      move,
      drop,
      retarget,
      placeRow,
      unmounted,
    }),
    [
      rowHeight,
      session,
      aside,
      heading,
      lifted,
      liftedY,
      translation,
      waiting,
      begin,
      move,
      drop,
      retarget,
      placeRow,
      unmounted,
    ],
  );

  // The lifted copy, drawn over the list once JavaScript knows the drag.
  const liftedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: liftedTop(anchor.get() + translation.get(), height.get(), floor(), rowHeight) },
    ],
  }));

  return {
    drag,
    rowDrag,
    headingSeat,
    liftedStyle,
    height,
    scroll: listScroll,
    stickyScroll,
    scrollRef,
  };
}

/**
 * A row's side: its handle's pan (off while [enabled] is false), and its offset (stepping aside, or
 * following the finger while it's the lifted row), which its view takes with its [seat]
 * (`SeatedRow`).
 */
export function useDraggedRow(rowDrag: DragRows, key: string, index: number, enabled = true) {
  const {
    rowHeight,
    session,
    aside,
    heading,
    lifted,
    liftedY,
    waiting,
    begin,
    move,
    drop,
    retarget,
    placeRow,
    unmounted,
  } = rowDrag;
  const seat = useRowSeat();
  const { ui } = seat;
  const rowIndex = useSharedValue(index);

  // A new index lands with the offset it calls for, in one step on the UI thread.
  const placedAt = useRef(index);
  const place = useCallback(
    (next: number, always = false) => {
      if (!always && placedAt.current === next) return;
      placedAt.current = next;
      scheduleOnUI(() => {
        "worklet";
        rowIndex.set(next);
        const current = aside.get();
        // A drop is landing: the list seats the rows (`landRows`).
        if (!current.live && current.from !== -1) return;
        stepAside(
          ui,
          current.live
            ? reorderShift({
                index: reorderSlot(next, heading.get()),
                from: current.from,
                to: current.to,
              }) * rowHeight
            : 0,
        );
      });
    },
    [rowIndex, aside, heading, ui, rowHeight],
  );
  // [index] as the row last rendered (a row mounting mid-drag steps aside at once); after that
  // the list moves it as its keys change (`placeRow`), whether or not the row renders again.
  useLayoutEffect(() => place(index, true), [place, index]);
  useLayoutEffect(() => placeRow(key, { seat, place }), [placeRow, key, seat, place]);
  useLayoutEffect(() => () => unmounted(key), [unmounted, key]);

  // Rows glide aside as the drop target moves.
  useAnimatedReaction(
    () => {
      const current = aside.get();
      return current.live
        ? reorderShift({
            index: reorderSlot(rowIndex.get(), heading.get()),
            from: current.from,
            to: current.to,
          })
        : null;
    },
    (shift, before) => {
      if (shift === null || shift === before) return;
      stepAside(ui, shift * rowHeight, STEP_ASIDE);
    },
  );

  // The dragged row's place in the list moved (the queue changed under the
  // drag): the gap it leaves moves with it.
  useAnimatedReaction(
    () => reorderSlot(rowIndex.get(), heading.get()),
    (now, before) => {
      const current = session.get();
      if (before === null || current === null || current.key !== key || current.from === now) {
        return;
      }
      session.set({ ...current, from: now });
      aside.set({ from: now, to: current.to, live: true });
      retarget();
    },
  );

  const style = useAnimatedStyle(() => {
    if (lifted.get() !== key) return { transform: [{ translateY: ui.offset.get() }] };
    const slot = reorderSlot(rowIndex.get(), heading.get());
    const top = reorderSlotTop({ from: slot, to: slot, rowHeight, heading: heading.get() });
    return { transform: [{ translateY: ui.rest.get() + liftedY.get() - top }] };
  });

  const pan = usePanGesture(
    useMemo(
      () => ({
        activateAfterLongPress: handleHold.activateAfterLongPress,
        minDistance: handleHold.minDistance,
        enabled,
        onActivate: (event: { translationY: number }) => {
          "worklet";
          // A drop still landing has the old order's indices: wait for the new one.
          if (aside.get().from !== -1) {
            waiting.set(key);
            return;
          }
          begin(key, rowIndex.get(), event.translationY);
        },
        onUpdate: (event: { translationY: number }) => {
          "worklet";
          const current = session.get();
          if (current?.key === key) {
            move(event.translationY);
          } else if (waiting.get() === key && aside.get().from === -1) {
            begin(key, rowIndex.get(), event.translationY);
          }
        },
        onFinalize: (event: { canceled: boolean }) => {
          "worklet";
          if (waiting.get() === key) waiting.set(null);
          if (session.get()?.key === key) drop(event.canceled);
        },
      }),
      [enabled, aside, waiting, begin, session, move, drop, key, rowIndex],
    ),
  );

  return { pan, style, seat };
}
