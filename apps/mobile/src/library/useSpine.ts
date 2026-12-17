import type { LegendListRef } from "@legendapp/list/react-native";
import { spineEntries, type IndexEntry } from "@wave/core";
import { useCallback, useMemo, useState, type RefObject } from "react";
import type { LayoutChangeEvent } from "react-native";

import { grid } from "@/catalog/grid";

const sameRow = (index: number): number => index;

/** What a list needs to draw the spine and follow it. */
export interface Spine {
  readonly show: boolean;
  /** The spine's letters, each with the list row it starts on. */
  readonly entries: readonly IndexEntry[];
  /** Jumps the list to a letter's first row. */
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
}

/**
 * Wires the A–Z spine to a list ordered by Core sort key. `toRow` maps an item
 * index to the list row holding it (album grids put two items on a row).
 */
export const useSpine = (
  sortKeys: readonly string[],
  list: RefObject<LegendListRef | null>,
  toRow: (index: number) => number = sameRow,
): Spine => {
  const entries = useMemo(
    () => spineEntries(sortKeys).map((entry) => ({ ...entry, index: toRow(entry.index) })),
    [sortKeys, toRow],
  );
  return useSpineEntries(entries, list);
};

/**
 * Wires the A–Z spine to a list whose letters are known already (Core's
 * `spineEntries`, each with the list row it starts on): a paged list reads
 * them with its order, without every row's sort key.
 */
export const useSpineEntries = (
  entries: readonly IndexEntry[],
  list: RefObject<LegendListRef | null>,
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
  };
};
