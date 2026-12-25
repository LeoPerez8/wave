import type { LegendListRef } from "@legendapp/list/react-native";
import { useImperativeHandle, useLayoutEffect, useRef, type Ref, type RefObject } from "react";
import { useWindowDimensions } from "react-native";

/** Runs [changed] once a new text or display size is drawn, before it is painted. */
const useNewSize = (changed: () => void) => {
  const { fontScale, width } = useWindowDimensions();
  const sizedFor = useRef({ fontScale, width });
  useLayoutEffect(() => {
    const before = sizedFor.current;
    if (before.fontScale === fontScale && before.width === width) return;
    sizedFor.current = { fontScale, width };
    changed();
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only a new size runs it.
  }, [fontScale, width]);
};

/**
 * Makes [list] forget its rows' sizes and keeps its first row in sight where it was, as far past
 * the row's top as before. Android tells the new height of the list's head only later, and Legend
 * List leaves the scroll as it is then: a taller head pushed the row down and the one before it into
 * sight, so each trip to larger text and back lost a row (#2833). The row is put back until the list
 * scrolls on or has another item there. Returns what stops that.
 */
const resizeInPlace = (list: LegendListRef): (() => void) | undefined => {
  const { start: row, scroll, data, positionAtIndex, sizeAtIndex } = list.getState();
  // The first row in sight at index 0 means the list's head shows: the offset holds as it is.
  if (row <= 0) {
    list.clearCaches();
    return undefined;
  }
  const item: unknown = data[row];
  const top = positionAtIndex(row);
  const height = sizeAtIndex(row) ?? 0;
  list.clearCaches();

  let past = 0;
  let placedAt = 0;
  let placing: Promise<void> | undefined;
  const place = () => {
    const viewOffset = -past * (sizeAtIndex(row) ?? 0);
    const placed = list.scrollToIndex({ index: row, animated: false, viewOffset });
    placing = placed;
    void placed.then(() => {
      if (placing === placed) placing = undefined;
    });
    placedAt = list.getState().scroll;
  };
  place();
  // With the row's top at the list's, what is left of the scroll is the head, at its old height.
  const head = placedAt - positionAtIndex(row);
  // Outside the row, the list ends too soon to put its top there, or has yet to scroll.
  const into = scroll - head - top;
  if (into > 0 && into < height) {
    past = into / height;
    place();
  }
  const stop = list.getState().listen("headerSize", () => {
    const now: unknown = list.getState().data[row];
    // Rows given a few a frame (`useStagedRows`) may not reach this one yet.
    if (now === undefined) return;
    if (now !== item) stop();
    else if (placing !== undefined || Math.abs(list.getState().scroll - placedAt) <= 1) place();
  });
  return stop;
};

/**
 * The ref every vertical Legend List is given, also handed to [outer]. Legend List keeps each row's
 * height, the fixed ones too, until the row is drawn again. A new text or display size makes all of
 * them wrong, so the list forgets them at once and keeps its place.
 */
export const useLegendListRef = (outer?: Ref<LegendListRef>): RefObject<LegendListRef | null> => {
  const list = useRef<LegendListRef>(null);
  useImperativeHandle(outer, () => list.current as LegendListRef, []);
  const stopHolding = useRef<() => void>(undefined);
  useNewSize(() => {
    stopHolding.current?.();
    stopHolding.current = list.current === null ? undefined : resizeInPlace(list.current);
  });
  return list;
};

/**
 * The ref of a row of cards that scrolls sideways. The row is as tall as its tallest card, which a
 * new size changes (#2755). A card's width doesn't follow the text, so the row stays where it was.
 */
export const useLegendRowRef = (): RefObject<LegendListRef | null> => {
  const list = useRef<LegendListRef>(null);
  useNewSize(() => list.current?.clearCaches());
  return list;
};
