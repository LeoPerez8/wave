import type { LegendListRef } from "@legendapp/list/react-native";
import { useImperativeHandle, useLayoutEffect, useRef, type Ref, type RefObject } from "react";
import { useWindowDimensions } from "react-native";

/**
 * The ref every vertical Legend List is given, also handed to [outer]. Legend List keeps each row's
 * height, the fixed ones too, until the row is drawn again. A new text or display size makes all of
 * them wrong, so the list forgets them at once and keeps the first row in sight at the top.
 */
export const useLegendListRef = (outer?: Ref<LegendListRef>): RefObject<LegendListRef | null> => {
  const list = useRef<LegendListRef>(null);
  useImperativeHandle(outer, () => list.current as LegendListRef, []);
  const { fontScale, width } = useWindowDimensions();
  const sizedFor = useRef({ fontScale, width });
  useLayoutEffect(() => {
    const before = sizedFor.current;
    if (before.fontScale === fontScale && before.width === width) return;
    sizedFor.current = { fontScale, width };
    const first = list.current?.getState().start ?? 0;
    list.current?.clearCaches();
    // The first row in sight at index 0 means the list's head shows: the offset holds as it is.
    if (first > 0) void list.current?.scrollToIndex({ index: first, animated: false });
  }, [fontScale, width]);
  return list;
};
