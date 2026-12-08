import { type SearchFilter, toggleSearchFilter } from "@wave/core";
import { type ComponentRef, createRef, useSyncExternalStore } from "react";
import type { TextInput } from "react-native";

/**
 * Search's field draws with the tab bar while Search shows (#1936): glass
 * blurs only what sits behind it as a sibling, so the field floats with the
 * chrome, outside the Search screen's backdrop. The query and the filter pills
 * are kept here, read by the screen (results) and by the bar (field, pills);
 * the screen takes the field's events while it's mounted.
 */

type Listener = () => void;

const store = <T>(initial: T) => {
  let value = initial;
  const listeners = new Set<Listener>();
  return {
    get: (): T => value,
    set: (next: T): void => {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: Listener): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

const NO_FILTERS: readonly SearchFilter[] = [];

const query = store("");
const filters = store<readonly SearchFilter[]>(NO_FILTERS);

export const getSearchQuery = query.get;
export const setSearchQuery = query.set;
export const useSearchQuery = (): string => useSyncExternalStore(query.subscribe, query.get);

export const getSearchFilters = filters.get;
export const useSearchFilters = (): readonly SearchFilter[] =>
  useSyncExternalStore(filters.subscribe, filters.get);
export const toggleSearchBarFilter = (filter: SearchFilter): void =>
  filters.set(toggleSearchFilter(filters.get(), filter));
export const clearSearchFilters = (): void => filters.set(NO_FILTERS);

/**
 * Whether the field on the bar has focus, as it reports it: Search's field
 * and pills ride only the keyboard it raised (`useKeyboardRide`).
 */
export const searchFieldFocus = store(false);

/** The field on the bar, for Search's focus (`useSearchFieldFocus`). */
export const searchFieldRef = createRef<ComponentRef<typeof TextInput>>();

/** What the Search screen does with the field's events. */
export interface SearchFieldHandlers {
  readonly onChange: (text: string) => void;
  readonly onSubmit: () => void;
  /** The field was laid out: it is in the window. */
  readonly onLayout: () => void;
  /** The field left the window (Search was left, and the bar took its tabs back). */
  readonly onDetach: () => void;
  readonly onFocusChange: (focused: boolean) => void;
}

let handlers: SearchFieldHandlers | null = null;
let laidOut = false;

/**
 * The Search screen takes the field's events while it's mounted; returns how
 * to let them go. A field laid out before the screen took them is reported at
 * once, so its focus isn't lost.
 */
export function takeSearchField(next: SearchFieldHandlers): () => void {
  handlers = next;
  if (laidOut) next.onLayout();
  return () => {
    if (handlers === next) handlers = null;
  };
}

/** The field's events, as the bar's field reports them. */
export const searchFieldEvents = {
  change: (text: string): void => {
    if (handlers === null) setSearchQuery(text);
    else handlers.onChange(text);
  },
  submit: (): void => handlers?.onSubmit(),
  layout: (): void => {
    laidOut = true;
    handlers?.onLayout();
  },
  unmount: (): void => {
    laidOut = false;
    searchFieldFocus.set(false);
    handlers?.onDetach();
  },
  focusChange: (focused: boolean): void => {
    searchFieldFocus.set(focused);
    handlers?.onFocusChange(focused);
  },
};
