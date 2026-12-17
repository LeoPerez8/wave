import {
  allSelected,
  extendSelection,
  NO_SELECTION,
  selectAll,
  selectedCount,
  selectedInOrder,
  selectionOf,
  selectionRange,
  toggleSelected,
  type Selection,
  type SelectionRange,
} from "@wave/core";
import { useMemo, useSyncExternalStore } from "react";

import { makeExternalStore } from "@wave/client/externalStore";
import type { ActionItems } from "@/playback/actionTargets";

/**
 * Selection mode: one list at a time has checked items, and while it does the
 * chrome swaps the mini player and tab bar for the selection bar (and the
 * screen's top for "N selected"). The list owning the selection describes
 * itself with a `SelectionSource`; `useListSelection` does that for a list.
 */
export interface SelectionSource<T> {
  /** The list's items, in the order it shows them now (read when needed). */
  readonly items: () => readonly T[];
  /** An item's key: stable across sorts (its id). */
  readonly keyOf: (item: T) => string;
  /**
   * What the actions act on, given the checked items in list order; null while
   * the list still reads what they need (the bar shows once it has them).
   */
  readonly target: (selected: readonly T[]) => ActionItems | null;
  /** False for a selection with no Select All (Home's, spread over its sections). */
  readonly selectAll?: boolean | undefined;
  /**
   * Select to Here (a long press while selecting): the rows as the list shows them now, after
   * its search, those it can't check included ([items] when absent). Undefined turns it off
   * (Home and Search, whose lists cross sections).
   */
  readonly range?:
    | {
        readonly shown: () => readonly T[];
        readonly canSelect: (item: T) => boolean;
        /** A search narrows the list: the card counts "in this search". */
        readonly searching: boolean;
      }
    | undefined;
}

/**
 * Where the selecting list sits, which decides whose chrome shows the
 * selection: the screens' (the tabs' and Library's layouts swap the mini
 * player and tab bar for it) or Now Playing's (`NowPlayingSelectionChrome`,
 * over the sheet, the screens' chrome left as it was under it).
 */
export type SelectionPlace = "screen" | "nowPlaying";

interface SelectionState {
  /** The list selecting, or null outside selection mode. */
  readonly owner: object | null;
  readonly place: SelectionPlace;
  readonly selection: Selection<string>;
  // Stored without its item type; only `owner`'s own hook writes it.
  readonly source: SelectionSource<unknown> | null;
}

const IDLE: SelectionState = {
  owner: null,
  place: "screen",
  selection: NO_SELECTION,
  source: null,
};

const state = makeExternalStore<SelectionState>(IDLE);

/** Starts selection mode for [owner]'s list, in [place], with [key] checked. */
export const startSelection = <T>(
  owner: object,
  source: SelectionSource<T>,
  key: string,
  place: SelectionPlace = "screen",
): void =>
  state.set({
    owner,
    place,
    selection: selectionOf([key]),
    source: source as unknown as SelectionSource<unknown>,
  });

/** The checked keys now (empty outside selection mode). */
export const currentSelection = (): Selection<string> => state.get().selection;

/** Leaves selection mode (Done, Back, an action run, the list going away…). */
export const endSelection = (): void => state.set(IDLE);

/** Ends selection mode only if [owner] is the list selecting. */
export const endSelectionOf = (owner: object): void => {
  if (state.get().owner === owner) endSelection();
};

/** Ends selection mode only if the list selecting sits in [place] (Now Playing closing). */
export const endSelectionIn = (place: SelectionPlace): void => {
  const current = state.get();
  if (current.owner !== null && current.place === place) endSelection();
};

/** Checks or unchecks [key]; unchecking the last item leaves selection mode. */
export const toggleInSelection = (key: string): void => {
  const current = state.get();
  if (current.owner === null) return;
  const selection = toggleSelected(current.selection, key);
  state.set(selectedCount(selection) === 0 ? IDLE : { ...current, selection });
};

/** What Select to Here would do from [key] in the selecting list, or null when it's off there. */
export const selectionRangeTo = (
  key: string,
): { readonly range: SelectionRange<string>; readonly searching: boolean } | null => {
  const { owner, source, selection } = state.get();
  if (owner === null || source === null || source.range === undefined) return null;
  const { shown, canSelect, searching } = source.range;
  return {
    range: selectionRange(selection, shown(), source.keyOf, key, canSelect),
    searching,
  };
};

/** The selecting list's item with [key], as the list shows it now. */
export const selectionItem = (key: string): unknown => {
  const { source } = state.get();
  if (source === null) return undefined;
  const items = source.range?.shown() ?? source.items();
  return items.find((item) => source.keyOf(item) === key);
};

/** What the actions would act on for [items] of the selecting list (a card's heading). */
export const selectionTargetOf = (items: readonly unknown[]): ActionItems | null => {
  const { source } = state.get();
  return source === null ? null : source.target(items);
};

/** Checks the rows from the last checked one to [key] (Select to Here), unchecking nothing. */
export const selectRangeTo = (key: string): boolean => {
  const planned = selectionRangeTo(key);
  if (planned === null || !planned.range.ok) return false;
  const { keys } = planned.range;
  state.update((current) => ({ ...current, selection: extendSelection(current.selection, keys) }));
  return true;
};

/** Checks every item of the selecting list. */
export const selectAllInList = (): void => {
  const { owner, source } = state.get();
  if (owner === null || source === null) return;
  state.update((current) => ({ ...current, selection: selectAll(source.items(), source.keyOf) }));
};

/**
 * [owner]'s list changed (re-sorted, say): the same items stay checked, and
 * what reads the list reads the new one.
 */
export const updateSelectionSource = <T>(owner: object, source: SelectionSource<T>): void => {
  if (state.get().owner === owner)
    state.update((current) => ({
      ...current,
      source: source as unknown as SelectionSource<unknown>,
    }));
};

const targetOf = ({ selection, source }: SelectionState): ActionItems | null =>
  source === null ? null : source.target(selectedInOrder(selection, source.items(), source.keyOf));

const useSelectionState = (): SelectionState => useSyncExternalStore(state.subscribe, state.get);

/**
 * Whether a list in [place] is in selection mode: the screens' (the chrome
 * swaps itself for the selection bar), or Now Playing's.
 */
export const useIsSelecting = (place: SelectionPlace = "screen"): boolean =>
  useSyncExternalStore(state.subscribe, () => {
    const current = state.get();
    return current.owner !== null && current.place === place;
  });

/** The checked keys while [owner] is selecting, otherwise null. */
export const useSelectionOf = (owner: object): Selection<string> | null => {
  // Publishing the list's latest source must not render it again: its items may be derived anew.
  return useSyncExternalStore(state.subscribe, () => {
    const current = state.get();
    return current.owner === owner ? current.selection : null;
  });
};

/**
 * "N selected", whether the list offers Select All, and whether it has
 * anything left to check; null outside selection mode.
 */
export const useSelectionSummary = (): {
  readonly count: number;
  readonly selectAll: boolean;
  readonly all: boolean;
} | null => {
  const { owner, selection, source } = useSelectionState();
  if (owner === null || source === null) return null;
  const selectAll = source.selectAll !== false;
  return {
    count: selectedCount(selection),
    selectAll,
    // Without Select All, nothing reads the list to answer it.
    all: selectAll && allSelected(selection, source.items(), source.keyOf),
  };
};

/** What the actions act on: the checked items in the list's order; null outside selection mode. */
export const useSelectedTarget = (): ActionItems | null => {
  const current = useSelectionState();
  return useMemo(() => targetOf(current), [current]);
};
