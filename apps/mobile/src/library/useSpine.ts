import type { LegendListRef } from "@legendapp/list/react-native";
import { spineEntries, type IndexEntry } from "@wave/core";
import { useCallback, useMemo, useState, type RefObject } from "react";
import type { LayoutChangeEvent } from "react-native";
import type { SharedValue } from "react-native-reanimated";

import { grid } from "@/catalog/grid";

import { goWithRows, type PrepareRows, type WhenSettled } from "./listJump";

/** What a list needs to draw the spine and follow it. */
export interface Spine {
  readonly show: boolean;
  /** The spine's letters, years or months, each with the list row it starts on. */
  readonly entries: readonly IndexEntry[];
  /**
   * Jumps the list to a place's first row, once its rows are read and [whenSettled] lets it, and
   * says when it is there.
   */
  readonly onJump: (entry: IndexEntry, landed?: () => void, whenSettled?: WhenSettled) => void;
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
 * [scroll], the spine follows the head up instead of staying under it. A list read in pages
 * gives how to [prepare] a place's rows.
 */
export const useSpineEntries = (
  entries: readonly IndexEntry[],
  list: RefObject<LegendListRef | null>,
  { scroll, prepare }: { scroll?: SharedValue<number>; prepare?: PrepareRows } = {},
): Spine => {
  const onJump = useCallback(
    (entry: IndexEntry, landed?: () => void, whenSettled?: WhenSettled) =>
      goWithRows(list, entry.index, prepare, landed, whenSettled),
    [list, prepare],
  );
  const topRow = useCallback(() => list.current?.getState().start ?? 0, [list]);
  const [headHeight, setHeadHeight] = useState(0);
  const onHeadLayout = useCallback(
    (event: LayoutChangeEvent) => setHeadHeight(event.nativeEvent.layout.height),
    [],
  );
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
  };
};
