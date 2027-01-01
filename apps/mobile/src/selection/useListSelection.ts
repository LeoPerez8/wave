import { isSelected, withSelectedKept, type Selection } from "@wave/core";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { addScreenBackHandler } from "@/overlay/back";
import type { ActionItems } from "@/playback/actionTargets";

import {
  currentSelection,
  endSelectionOf,
  setSelectionOf,
  startSelection,
  toggleInSelection,
  updateSelectionSource,
  useSelectionOf,
  type SelectionPlace,
  type SelectionSource,
} from "./selection";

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
  /** A drag-select's step: the checked keys now; [ending] when the finger lifts. */
  readonly set: (selection: Selection<string>, ending?: boolean) => void;
}

type SelectableRows<T> = Required<Pick<SelectionSource<T>, "items" | "selected" | "allSelected">>;

type ListItems<T> =
  | {
      items: SelectableRows<T>;
      lookup?: undefined;
      /** Only a complete list can confirm that a checked occurrence went away. */
      reconcile?: SelectionSource<T>["reconcile"];
    }
  | {
      items: readonly T[] | (() => readonly T[]) | SelectableRows<T>;
      lookup?: ((key: string) => T | undefined) | undefined;
      reconcile?: undefined;
    };

/**
 * Makes a list selectable: give it the items in the order it shows them, how
 * to key them (stable across sorts), and what the actions act on. Android
 * Back leaves selection mode, and so does the list going away.
 *
 * A list whose items come and go while selecting (Search, as the query
 * changes; a list with Find or a filter) gives `lookup`: checked items that
 * leave it stay checked, and the actions take them after the shown ones, in
 * the order they were checked. Select All checks only the shown items, unless
 * `allKeepsHidden` (Search) adds them to the hidden ones.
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
  reconcile,
  allKeepsHidden = false,
  place = "screen",
  selectAll = true,
}: ListItems<T> & {
  keyOf: (item: T) => string;
  target: (selected: readonly T[]) => ActionItems | null;
  /** True keeps the checked items `lookup` finds when Select All is used (Search). */
  allKeepsHidden?: boolean | undefined;
  place?: SelectionPlace | undefined;
  /** False hides Select All (Home, whose selection spans its sections). */
  selectAll?: boolean | undefined;
}): ListSelection<T> {
  // A stable identity for this list, which no other list can share.
  const [owner] = useState(() => ({}));
  const selection = useSelectionOf(owner);
  const selecting = selection !== null;

  const source = useMemo<SelectionSource<T>>(() => {
    const rows = typeof items === "object" && "items" in items;
    if (rows && lookup === undefined) return { ...items, keyOf, target, selectAll, reconcile };
    const shown = rows ? items.items : typeof items === "function" ? items : () => items;
    return {
      items:
        lookup === undefined
          ? shown
          : () => withSelectedKept(shown(), currentSelection(), keyOf, lookup),
      all: allKeepsHidden ? undefined : shown,
      keyOf,
      target,
      selectAll,
    };
  }, [items, keyOf, target, lookup, allKeepsHidden, selectAll, reconcile]);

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

  // A menu can outlive the render that opened it. Read the committed list when Select runs.
  const rows: readonly T[] | null = Array.isArray(items) ? items : null;
  const committed = useRef<{
    source: SelectionSource<T>;
    rows: readonly T[] | null;
    lookup: typeof lookup;
  } | null>(null);
  useLayoutEffect(() => {
    committed.current = { source, rows, lookup };
    return () => {
      committed.current = null;
    };
  }, [source, rows, lookup]);
  const start = useCallback(
    (item: T) => {
      const current = committed.current;
      if (current === null) return;
      const key = keyOf(item);
      // Only a menu from an older array needs a membership check. Lazy lists
      // may still be loading, and selectable rows validate in startSelection.
      if (
        current.rows !== null &&
        current.rows !== rows &&
        !current.rows.some((row) => current.source.keyOf(row) === key) &&
        current.lookup?.(key) === undefined
      )
        return;
      startSelection(owner, current.source, key, place);
    },
    [owner, keyOf, place, rows],
  );
  // Only a saved toggle from another selectable order needs to recheck the
  // occurrence. Keep the callback stable outside selection and for lazy lists.
  const order = selecting ? source.selected : undefined;
  const toggle = useCallback(
    (item: T) => {
      const current = committed.current?.source;
      if (!current) return;
      const key = keyOf(item);
      if (
        current.selected &&
        current.selected !== order &&
        !current.items().some((row) => current.keyOf(row) === key)
      )
        return;
      toggleInSelection(owner, key);
    },
    [owner, keyOf, order],
  );
  const end = useCallback(() => endSelectionOf(owner), [owner]);
  const set = useCallback(
    (next: Selection<string>, ending?: boolean) => setSelectionOf(owner, next, ending),
    [owner],
  );
  const isChecked = useCallback(
    (item: T) => selection !== null && isSelected(selection, keyOf(item)),
    [selection, keyOf],
  );

  // One object per change, so rows can depend on it (`selectableRow`).
  return useMemo(
    () => ({ selecting, selection, isChecked, start, toggle, end, set }),
    [selecting, selection, isChecked, start, toggle, end, set],
  );
}
