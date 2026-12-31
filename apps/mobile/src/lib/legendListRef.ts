import type { LegendListRef } from "@legendapp/list/react-native";
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type Ref,
  type RefObject,
} from "react";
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
 * The ref every vertical Legend List is given, also handed to [outer]. Legend List keeps each row's
 * height, the fixed ones too, until the row is drawn again. A new text or display size makes all of
 * them wrong, so the list forgets them at once and keeps the first row in sight at the same place.
 */
export const useLegendListRef = (outer?: Ref<LegendListRef>): RefObject<LegendListRef | null> => {
  const list = useRef<LegendListRef>(null);
  useImperativeHandle(outer, () => list.current as LegendListRef, []);
  const frame = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );
  useNewSize(() => {
    const handle = list.current;
    if (handle === null) return;
    const before = handle.getState() as ReturnType<LegendListRef["getState"]> & {
      readonly headerSize?: number;
    };
    const first = before.start ?? 0;
    // The row's place below the list's head, kept across the new text or display size (#2833).
    const within =
      first > 0 && before.scroll !== undefined
        ? Math.max(
            0,
            before.scroll - (before.headerSize ?? 0) - (before.positionAtIndex(first) ?? 0),
          )
        : 0;
    handle.clearCaches();
    // The first row in sight at index 0 means the list's head shows: the offset holds as it is.
    if (first === 0) return;
    const restore = () => {
      // A head that grows or shrinks lays out after the effect: place the row again once it has.
      void handle.scrollToIndex({ index: first, animated: false, viewOffset: -within });
    };
    restore();
    // A list with no head has nothing that lays out after this effect.
    if ((before.headerSize ?? 0) === 0) return;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      restore();
    });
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
