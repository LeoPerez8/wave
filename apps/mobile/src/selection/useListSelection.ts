import { isSelected, withSelectedKept, type Selection } from "@wave/core";
import { useCallback, useEffect, useMemo, useState } from "react";

import { addScreenBackHandler } from "@/overlay/back";
import type { ActionItems } from "@/playback/actionTargets";

import {
  currentSelection,
  endSelectionOf,
  startSelection,
  toggleInSelection,
  updateSelectionSource,
  useSelectionOf,
  type SelectionPlace,
  type SelectionSource,
} from "./selection";
import { openSelectToHere, selectToHereNow } from "./selectToHere";

const always = (): boolean => true;

export interface ListSelection<T> {
  /** This list is in selection mode: rows show check cells and taps toggle. */
  readonly selecting: boolean;
  /** The checked keys while selecting (for a list's `extraData`). */
  readonly selection: Selection<string> | null;
  readonly isChecked: (item: T) => boolean;
  /** Enters selection mode with [item] checked (the menu's Select). */
  readonly start: (item: T) => void;
  /** Checks or unchecks [item]; unchecking the last one leaves selection mode. */
  readonly toggle: (item: T) => void;
  /** Ends this list's selection if it owns the global selection. */
  readonly end: () => void;
  /**
   * While selecting, a long press on [item]: Select to Here's card (from the last checked row
   * to it). Does nothing where the list has it off.
   */
  readonly rangeTo: (item: T) => void;
  /** TalkBack's Select to Here: checks the range at once and announces the new count. */
  readonly rangeNow: (item: T) => void;
  /** Whether the list offers Select to Here (its rows add the TalkBack action). */
  readonly ranges: boolean;
}

/**
 * Makes a list selectable: give it the items in the order it shows them, how
 * to key them (stable across sorts), and what the actions act on. Android
 * Back leaves selection mode, and so does the list going away.
 *
 * A list whose items come and go while selecting (Search, as the query
 * changes) gives `lookup`: checked items that leave it stay checked, and the
 * actions take them after the shown ones, in the order they were checked.
 *
 * A list in Now Playing gives `place: "nowPlaying"`: the sheet shows its
 * header and bar, and closing the sheet ends it. `selectAll: false` leaves
 * Select All out of the header.
 */
export function useListSelection<T>({
  items,
  keyOf,
  target,
  lookup,
  place = "screen",
  selectAll = true,
  shown,
  checkable,
  searching = false,
  range = true,
}: {
  items: readonly T[] | (() => readonly T[]);
  keyOf: (item: T) => string;
  target: (selected: readonly T[]) => ActionItems | null;
  lookup?: ((key: string) => T | undefined) | undefined;
  place?: SelectionPlace | undefined;
  /** False hides Select All (Home, whose selection spans its sections). */
  selectAll?: boolean | undefined;
  /**
   * The rows as the list shows them, after its search and with those it can't check
   * ([checkable] false), for Select to Here; [items] when absent.
   */
  shown?: readonly T[] | undefined;
  checkable?: ((item: T) => boolean) | undefined;
  /** A search narrows [shown]. */
  searching?: boolean | undefined;
  /** False leaves Select to Here out (Home and Search, whose rows cross sections). */
  range?: boolean | undefined;
}): ListSelection<T> {
  // A stable identity for this list, which no other list can share.
  const [owner] = useState(() => ({}));
  const selection = useSelectionOf(owner);
  const selecting = selection !== null;

  const source = useMemo<SelectionSource<T>>(
    () => ({
      items: () => {
        const currentItems = typeof items === "function" ? items() : items;
        return lookup === undefined
          ? currentItems
          : withSelectedKept(currentItems, currentSelection(), keyOf, lookup);
      },
      keyOf,
      target,
      selectAll,
      range: range
        ? {
            shown: () =>
              shown ?? (typeof items === "function" ? items() : items),
            canSelect: checkable ?? always,
            searching,
          }
        : undefined,
    }),
    [items, keyOf, target, lookup, selectAll, range, shown, checkable, searching],
  );

  useEffect(() => () => endSelectionOf(owner), [owner]);

  // A new sort (or a rescan) keeps the same items checked; the bar acts in the new order.
  useEffect(() => updateSelectionSource(owner, source), [owner, source]);

  useEffect(() => {
    if (!selecting) return;
    return addScreenBackHandler(() => {
      endSelectionOf(owner);
      return true;
    });
  }, [owner, selecting]);

  const start = useCallback(
    (item: T) => startSelection(owner, source, keyOf(item), place),
    [owner, source, keyOf, place],
  );
  const toggle = useCallback((item: T) => toggleInSelection(keyOf(item)), [keyOf]);
  const end = useCallback(() => endSelectionOf(owner), [owner]);
  const rangeTo = useCallback((item: T) => openSelectToHere(keyOf(item)), [keyOf]);
  const rangeNow = useCallback((item: T) => selectToHereNow(keyOf(item)), [keyOf]);
  const isChecked = useCallback(
    (item: T) => selection !== null && isSelected(selection, keyOf(item)),
    [selection, keyOf],
  );

  // One object per change, so rows can depend on it (`selectableRow`).
  return useMemo(
    () => ({
      selecting,
      selection,
      isChecked,
      start,
      toggle,
      end,
      rangeTo,
      rangeNow,
      ranges: range,
    }),
    [selecting, selection, isChecked, start, toggle, end, rangeTo, rangeNow, range],
  );
}
