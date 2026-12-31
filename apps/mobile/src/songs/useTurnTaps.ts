import type { LegendListRef } from "@legendapp/list/react-native";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import type { GestureResponderEvent, LayoutChangeEvent } from "react-native";

import { measureRectNow, type Measurable } from "@/motion/measureRect";
import type { OrderInSight } from "@/motion/OrderRow";
import { useLongPressDelayMs } from "@/settings/longPressDelay";

/** How far a finger goes, in dp, before it is no tap. */
const SLOP = 10;
/** The longest a new order waits for a finger, in ms: one that rests longer is no tap. */
const WAITS = 500;

/**
 * How long Android may still keep touches from the rows once JS has given them back, in ms: the
 * list answers a finger that came down in it.
 */
const GIVES_BACK = 100;

/** A row in sight as its order began to give way, by where it is in the list's rows. */
interface Row {
  readonly key: string;
  readonly top: number;
  readonly bottom: number;
}

/** A finger on the list, and the row it came down on while the rows took no touch. */
interface Finger {
  readonly x: number;
  readonly y: number;
  readonly at: number;
  readonly key: string;
}

/** Whether a finger is down on a list, whether a row took it, and what waits for it to leave. */
export const useFingerLift = () => {
  const down = useRef(false);
  const waiting = useRef<{ run: () => void; late: ReturnType<typeof setTimeout> } | null>(null);
  const lift = useCallback(() => {
    down.current = false;
    const next = waiting.current;
    if (next === null) return;
    waiting.current = null;
    clearTimeout(next.late);
    next.run();
  }, []);
  const onRow = useRef(false);
  /** A row took the touch now on its way up to the list. */
  const onRowTouch = useCallback(() => {
    onRow.current = true;
  }, []);
  /** The finger came down, as the list hears it. Returns whether a row took the touch. */
  const press = useCallback(() => {
    const took = onRow.current;
    onRow.current = false;
    down.current = true;
    return took;
  }, []);
  /** Runs [run] at once, or as the finger that is down leaves. */
  const whenLifted = useCallback(
    (run: () => void) => {
      if (waiting.current !== null) clearTimeout(waiting.current.late);
      waiting.current = null;
      if (down.current) waiting.current = { run, late: setTimeout(lift, WAITS) };
      else run();
    },
    [lift],
  );
  useEffect(
    () => () => {
      if (waiting.current !== null) clearTimeout(waiting.current.late);
    },
    [],
  );
  return useMemo(
    () => ({ press, lift, whenLifted, onRowTouch }),
    [press, lift, whenLifted, onRowTouch],
  );
};
export type FingerLift = ReturnType<typeof useFingerLift>;

/**
 * A tap on a song list as one order gives way to another (`useOrderFade`). It is for the row the
 * eye reads: the old order's until the new one is half in, the new one's from then on. React has
 * let go of the old rows by then, and drops a touch on them, so the list's own view hears it and
 * finds the row by its place (#3358). A finger already down on a row has the change wait for it.
 *
 * Android and JS take the touches from the rows, and give them back, at different moments, so what
 * Android aimed the touch at decides who answers: a row that took it does, and the list doesn't.
 *
 * [data] holds the old order until its turn has begun, [keyOf] gives the key of a row
 * a tap acts on, and [end] is the room at the rows' end, in dp, where a tap does nothing.
 */
export function useTurnTaps<T>({
  list,
  data,
  keyOf,
  end,
  inSight: { turning },
  finger: { press, lift },
  onTap,
}: {
  list: RefObject<LegendListRef | null>;
  data: readonly T[];
  keyOf: (item: T, index: number) => string | undefined;
  end: number;
  inSight: Pick<OrderInSight, "turning">;
  finger: Pick<FingerLift, "press" | "lift">;
  onTap: (key: string) => void;
}) {
  const header = useRef(0);
  const finger = useRef<Finger | null>(null);
  const rows = useRef<readonly Row[]>([]);
  const drawn = useRef({ data, keyOf });
  /** When the last turn gave the rows their touches back, on the touches' clock. */
  const gaveBack = useRef(-Infinity);
  const holdMs = useLongPressDelayMs();
  useLayoutEffect(() => {
    drawn.current = { data, keyOf };
  });
  const rowsNow = useCallback((): Row[] => {
    const state = list.current?.getState();
    const { data: items, keyOf: keyAt } = drawn.current;
    const seen: Row[] = [];
    if (state === undefined) return seen;
    const last = Math.min(state.endBuffered, items.length - 1);
    for (let index = Math.max(0, state.startBuffered); index <= last; index++) {
      const key = keyAt(items[index]!, index);
      const top = state.positionAtIndex(index);
      const size = state.sizeAtIndex(index);
      if (key !== undefined && size !== undefined) seen.push({ key, top, bottom: top + size });
    }
    return seen;
  }, [list]);
  useLayoutEffect(
    () =>
      turning.subscribe(() => {
        if (turning.get()) rows.current = rowsNow();
        else gaveBack.current = performance.now();
      }),
    [turning, rowsNow],
  );

  const onTouchStart = useCallback(
    ({ nativeEvent, currentTarget }: GestureResponderEvent) => {
      const { pageX: x, pageY: y, timestamp: at, touches } = nativeEvent;
      finger.current = null;
      const rowTook = press();
      if (touches.length > 1 || rowTook) return;
      const turns = turning.get();
      if (!turns && at >= gaveBack.current + GIVES_BACK) return;
      const frame = measureRectNow(currentTarget as unknown as Measurable);
      const scroll = list.current?.getState().scroll;
      if (!frame || scroll === undefined || x >= frame.right - end) return;
      const place = y - frame.top + scroll - header.current;
      const key = (turns || at < gaveBack.current ? rows.current : rowsNow()).find(
        (row) => place >= row.top && place < row.bottom,
      )?.key;
      if (key !== undefined) finger.current = { x, y, at, key };
    },
    [list, turning, press, end, rowsNow],
  );
  const onTouchEnd = useCallback(
    ({ nativeEvent: { pageX, pageY, timestamp } }: GestureResponderEvent) => {
      const was = finger.current;
      finger.current = null;
      if (
        was !== null &&
        Math.hypot(pageX - was.x, pageY - was.y) < SLOP &&
        timestamp - was.at < holdMs
      )
        onTap(was.key);
      lift();
    },
    [holdMs, onTap, lift],
  );
  const onTouchCancel = useCallback(() => {
    finger.current = null;
    lift();
  }, [lift]);
  /** The head's height: the rows' places count from its end. */
  const onHeaderLayout = useCallback((event: LayoutChangeEvent) => {
    header.current = event.nativeEvent.layout.height;
  }, []);
  return { touches: { onTouchStart, onTouchEnd, onTouchCancel }, onHeaderLayout };
}
