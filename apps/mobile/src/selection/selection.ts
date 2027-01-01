import {
  allSelected,
  NO_SELECTION,
  selectAll,
  selectedCount,
  selectedInOrder,
  selectionOf,
  toggleSelected,
  type Selection,
} from "@wave/core";
import { use, useSyncExternalStore } from "react";

import { makeExternalStore } from "@wave/client/externalStore";
import type { ActionItems } from "@/playback/actionTargets";

import { SelectionTravelContext } from "./selectionTravel";

/**
 * Selection mode: one list at a time has checked items, and while it does the
 * chrome swaps the mini player and tab bar for the selection bar (and the
 * screen's top for "N selected"). The list owning the selection describes
 * itself with a `SelectionSource`; `useListSelection` does that for a list.
 */
export interface SelectionSource<T> {
  /** The list's items, in the order it shows them now (read when needed). */
  readonly items: () => readonly T[];
  /** Only a complete order can retire checked keys that disappeared. */
  readonly reconcile?: ((selection: Selection<string>) => Selection<string>) | undefined;
  /** A list with ineligible rows can gather its first target and membership together. */
  readonly selected?: (selection: Selection<string>) => readonly T[];
  readonly allSelected?: (selection: Selection<string>) => boolean;
  /** What Select All checks, when it isn't all of `items` (checked ones a filter hides). */
  readonly all?: (() => readonly T[]) | undefined;
  /** An item's key: stable across sorts (its id). */
  readonly keyOf: (item: T) => string;
  /**
   * What the actions act on, given the checked items in list order; null while
   * the list still reads what they need (the bar shows once it has them).
   */
  readonly target: (selected: readonly T[]) => ActionItems | null;
  /** False for a selection with no Select All (Home's, spread over its sections). */
  readonly selectAll?: boolean | undefined;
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
  /** A drag-select's finger is down: the selection bar waits for it to lift (#2488). */
  readonly dragging: boolean;
  /** A drag still publishes keys from its starting order until the finger lifts. */
  readonly onLift?: SelectionSource<unknown>["reconcile"];
}

const IDLE: SelectionState = {
  owner: null,
  place: "screen",
  selection: NO_SELECTION,
  source: null,
  dragging: false,
};

const state = makeExternalStore<SelectionState>(IDLE);

/** The selection that just ended, which its chrome shows on its way out. */
let ended: SelectionState = IDLE;
const end = (): void => {
  const current = state.get();
  if (current.owner !== null) ended = current;
  state.set(IDLE);
};
/** The chrome has gone: nothing holds the ended selection's list any more. */
export const forgetLastSelection = (): void => {
  ended = IDLE;
};

/** Starts selection mode for [owner]'s list, in [place], with [key] checked. */
export const startSelection = <T>(
  owner: object,
  source: SelectionSource<T>,
  key: string,
  place: SelectionPlace = "screen",
): void => {
  const selection = selectionOf([key]);
  const next: SelectionState = {
    owner,
    place,
    selection,
    source: source as unknown as SelectionSource<unknown>,
    dragging: false,
  };
  // A menu can name a copy that disappeared or became unavailable. Share the
  // eligibility read with the bar, even when this order has been selected before.
  if (source.selected) {
    const checked = source.selected(selection);
    if (checked.length === 0) return;
    targets.set(next, source.target(checked));
  }
  state.set(next);
};

/** The checked keys now (empty outside selection mode). */
export const currentSelection = (): Selection<string> => state.get().selection;

/** Leaves selection mode (Done, Back, an action run, the list going away…). */
export const endSelection = (): void => end();

/** Ends selection mode only if [owner] is the list selecting. */
export const endSelectionOf = (owner: object): void => {
  if (state.get().owner === owner) endSelection();
};

/** Ends selection mode only if the list selecting sits in [place] (Now Playing closing). */
export const endSelectionIn = (place: SelectionPlace): void => {
  const current = state.get();
  if (current.owner !== null && current.place === place) endSelection();
};

/**
 * The list whose drag-select's finger (`useDragSelect`) is down or last lifted: until a touch
 * begins on it again, a tap on its rows is that finger lifting, not a tap, and toggles nothing.
 */
let dragFinger: object | null = null;
/** A drag-select started on the selecting list: its finger's lift taps nothing. */
export const dragSelectBegan = (): void => {
  dragFinger = state.get().owner;
  if (dragFinger !== null) state.update((current) => ({ ...current, dragging: true }));
};
/** A finger came down on a selecting list: its tap is a tap again. */
export const touchBegan = (): void => {
  dragFinger = null;
};

/** Checks or unchecks [key]; unchecking the last item leaves selection mode. */
export const toggleInSelection = (owner: object, key: string): void => {
  const current = state.get();
  if (current.owner !== owner || owner === dragFinger) return;
  const selection = toggleSelected(current.selection, key);
  if (selectedCount(selection) === 0) end();
  else state.set({ ...current, selection });
};

/**
 * A drag-select's step (Core's `dragSelectTo`): [owner]'s list shows [selection] now. An empty
 * one keeps selection mode until the finger lifts ([ending]), as a last uncheck by tap ends it.
 */
export const setSelectionOf = (
  owner: object,
  selection: Selection<string>,
  ending = false,
): void => {
  const current = state.get();
  if (current.owner !== owner) return;
  if (!ending) return state.set({ ...current, selection });
  const left = current.onLift?.(selection) ?? selection;
  if (selectedCount(left) === 0) end();
  else state.set({ ...current, selection: left, dragging: false, onLift: undefined });
};

/** The items Select All checks. */
const allOf = <T>(source: SelectionSource<T>): readonly T[] => (source.all ?? source.items)();

/** Checks every item Select All covers, and nothing else. */
export const selectAllInList = (): void => {
  const { owner, source } = state.get();
  if (owner === null || source === null) return;
  state.update((current) => ({ ...current, selection: selectAll(allOf(source), source.keyOf) }));
};

/**
 * Publish the new order and any confirmed removals together so the header and bar agree.
 */
export const updateSelectionSource = <T>(owner: object, source: SelectionSource<T>): void => {
  const current = state.get();
  if (current.owner !== owner || current.source === source) return;
  const next = source as unknown as SelectionSource<unknown>;
  if (current.dragging)
    return state.set({ ...current, source: next, onLift: source.reconcile ?? current.onLift });
  const selection = source.reconcile?.(current.selection) ?? current.selection;
  if (selection !== current.selection && selectedCount(selection) === 0) return end();
  state.set({ ...current, selection, source: next });
};

const targets = new WeakMap<SelectionState, ActionItems | null>();
/**
 * What the actions act on in [current]: read once for each state, however many parts of the
 * chrome ask (the heading and the bar each did, on every drag-select step).
 */
const targetOf = (current: SelectionState): ActionItems | null => {
  if (targets.has(current)) return targets.get(current)!;
  const { selection, source } = current;
  const target =
    source === null
      ? null
      : source.target(
          source.selected?.(selection) ?? selectedInOrder(selection, source.items(), source.keyOf),
        );
  targets.set(current, target);
  return target;
};

/** The bar's target while a drag-select's finger is down: the one before it went down. */
let held: { readonly owner: object | null; readonly target: ActionItems | null } = {
  owner: null,
  target: null,
};
const barTarget = (current: SelectionState): ActionItems | null => {
  if (current.dragging && held.owner === current.owner) return held.target;
  held = { owner: current.owner, target: targetOf(current) };
  return held.target;
};

/** The selection the chrome shows: the running one, or the ended one while the chrome leaves. */
const useShownSelection = <T>(read: (shown: SelectionState) => T): T => {
  const leaving = use(SelectionTravelContext)?.leaving === true;
  return useSyncExternalStore(state.subscribe, () => read(leaving ? ended : state.get()));
};
const itself = (shown: SelectionState): SelectionState => shown;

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
  const { owner, selection, source } = useShownSelection(itself);
  if (owner === null || source === null) return null;
  const selectAll = source.selectAll !== false;
  return {
    count: selectedCount(selection),
    selectAll,
    // Without Select All, nothing reads the list to answer it.
    all:
      selectAll &&
      (source.allSelected?.(selection) ?? allSelected(selection, allOf(source), source.keyOf)),
  };
};

/** What the actions act on: the checked items in the list's order; null outside selection mode. */
export const useSelectedTarget = (): ActionItems | null => useShownSelection(targetOf);

/**
 * `useSelectedTarget` for the selection bar: while a drag-select's finger is down it keeps the
 * target from before the drag, and renders again once the finger lifts (#2488). Its actions
 * (whether Favorite or Unfavorite shows, what each would act on) were planned again on every row
 * the finger passed, while nothing could press them.
 */
export const useSelectionBarTarget = (): ActionItems | null => useShownSelection(barTarget);
