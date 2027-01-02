import type { LegendListRef } from "@legendapp/list/react-native";
import { useImperativeHandle, useLayoutEffect, useRef, type Ref, type RefObject } from "react";
import { useWindowDimensions } from "react-native";

/** Runs [changed] once a new text or display size is drawn, before it is painted. */
const useNewSize = (changed: () => void, beforeChange?: () => void) => {
  const { fontScale, width } = useWindowDimensions();
  const sizedFor = useRef({ fontScale, width });
  useLayoutEffect(() => {
    const before = sizedFor.current;
    if (before.fontScale === fontScale && before.width === width) return beforeChange;
    sizedFor.current = { fontScale, width };
    changed();
    return beforeChange;
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only a new size runs it.
  }, [fontScale, width]);
};

/**
 * The ref every vertical Legend List is given, also handed to [outer]. Legend List keeps each row's
 * height, the fixed ones too, until the row is drawn again. A new text or display size makes all of
 * them wrong, so the list forgets them at once and keeps the first row in sight at the top.
 */
export const useLegendListRef = (outer?: Ref<LegendListRef>): RefObject<LegendListRef | null> => {
  const list = useRef<LegendListRef>(null);
  useImperativeHandle(outer, () => list.current as LegendListRef, []);
  const anchor = useRef<{ list: LegendListRef; first: number } | null>(null);
  useNewSize(
    () => {
      const saved = anchor.current;
      anchor.current = null;
      const current = list.current;
      if (!current) return;
      const first = saved?.list === current ? saved.first : current.getState().start;
      current.clearCaches();
      // The first row in sight at index 0 means the list's head shows: the offset holds as it is.
      // A refresh can remove the anchor. Asking for a missing row queues a late
      // scroll that overrides the next drag.
      if (first > 0 && first < current.getState().data.length) {
        void current.scrollToIndex({ index: first, animated: false });
      }
    },
    () => {
      // Layout cleanup runs before child layout effects. A simultaneous data refresh
      // can otherwise translate the old pixel offset using the new row height.
      const current = list.current;
      anchor.current = current ? { list: current, first: current.getState().start } : null;
    },
  );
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
