import type { LegendListRef } from "@legendapp/list/react-native";
import { spineEntries, type IndexEntry } from "@wave/core";
import { useCallback, useId, useMemo, useState, type RefObject } from "react";
import type { LayoutChangeEvent } from "react-native";
import type { SharedValue } from "react-native-reanimated";

import { grid } from "@/catalog/grid";

/** What a list needs to draw the spine and follow it. */
export interface Spine {
  readonly show: boolean;
  /** The spine's letters, years or months, each with the list row it starts on. */
  readonly entries: readonly IndexEntry[];
  /** Jumps the list to a place's first row. */
  readonly onJump: (entry: IndexEntry) => void;
  /** The row at the top of the list on screen. */
  readonly topRow: () => number;
  /** Where the list's rows end on the right: clear of the spine's touch target when it shows, the margin otherwise. */
  readonly paddingRight: number;
  /**
   * How much further in than the page margin a row ends while the spine shows: the list itself
   * spans to the margin, so its head does too (#2384), and each row steps in by this.
   */
  readonly rowInset: number;
  /** The list head's height as laid out (`SpineHead`): the spine keeps below it. */
  readonly headHeight: number;
  readonly onHeadLayout: (event: LayoutChangeEvent) => void;
  /** The list's scroll, when the spine goes up with a tall head (`AlphabetSpine`). */
  readonly scroll?: SharedValue<number> | undefined;
  /**
   * The `nativeID` for the view around the list, which the plate's glass shows through. It holds
   * the list, never the spine (glass can't be inside its own backdrop), and has no ground of its
   * own, so Colour at the Top of Pages shows through it.
   */
  readonly backdropId: string;
}

/**
 * Wires the A–Z spine to a list ordered by Core sort key.
 */
export const useSpine = (
  sortKeys: readonly string[],
  list: RefObject<LegendListRef | null>,
): Spine => {
  const entries = useMemo(() => spineEntries(sortKeys), [sortKeys]);
  return useSpineEntries(entries, list);
};

/**
 * Wires the spine to a list whose places are known already: letters, or the years or months of
 * a list sorted by date (Core's `spineEntries`, `dateSpineEntries`), each with the list row it
 * starts on. A paged list reads them with its order, without every row's sort key. With its
 * [scroll], the spine follows the head up instead of staying under it.
 */
export const useSpineEntries = (
  entries: readonly IndexEntry[],
  list: RefObject<LegendListRef | null>,
  scroll?: SharedValue<number>,
): Spine => {
  const onJump = useCallback(
    (entry: IndexEntry) => {
      // A jump, not an animated scroll: scrolling through thousands of rows on
      // the way would render each of them and trail the finger.
      void list.current?.scrollToIndex({ index: entry.index, animated: false });
    },
    [list],
  );
  const topRow = useCallback(() => list.current?.getState().start ?? 0, [list]);
  const [headHeight, setHeadHeight] = useState(0);
  const onHeadLayout = useCallback(
    (event: LayoutChangeEvent) => setHeadHeight(event.nativeEvent.layout.height),
    [],
  );
  const backdropId = `wave-backdrop-spine-${useId()}`;
  const show = entries.length > 0;
  return {
    show,
    entries,
    onJump,
    topRow,
    paddingRight: show ? grid.spineHit + grid.spineInset : grid.margin,
    rowInset: show ? grid.spineHit + grid.spineInset - grid.margin : 0,
    headHeight,
    onHeadLayout,
    scroll,
    backdropId,
  };
};
