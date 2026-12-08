import type { TabBarTab } from "@wave/core";
import { useSyncExternalStore } from "react";

/**
 * Whether the Search tab shows, and the tab shown before it (#1936): the tab
 * bar then draws Search's field and a round pill leading back (Core's
 * `searchBar` picks its tab). A new value comes only when Search shows or
 * stops showing, never on every navigation.
 */
export interface SearchShown {
  readonly shown: boolean;
  /** The tab shown before Search, or null when Search was reached by a request from elsewhere. */
  readonly before: TabBarTab | null;
}

let value: SearchShown = { shown: false, before: null };
/** The last tab other than Search that showed. */
let last: TabBarTab | null = null;
/** A request from elsewhere (`openSearch`) is bringing Search up. */
let fromOutside = false;
const listeners = new Set<() => void>();

/**
 * The tabs layout reports the tab showing; null is a screen pushed over the
 * tabs, which hides the bar and leaves its shape as it was.
 */
export function followShownTab(tab: TabBarTab | null): void {
  const outside = fromOutside;
  fromOutside = false;
  if (tab === null) return;
  const search = tab === "search";
  if (!search) last = tab;
  if (search === value.shown) return;
  value = search ? { shown: true, before: outside ? null : last } : { shown: false, before: null };
  for (const listener of listeners) listener();
}

/** Search is being opened by a request from elsewhere (a card's Search button, Recognize). */
export function searchRequestedFromOutside(): void {
  fromOutside = true;
}

export const searchShown = {
  get: (): SearchShown => value,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export const useSearchShown = (): SearchShown =>
  useSyncExternalStore(searchShown.subscribe, searchShown.get);

/** Whether Search shows, alone: what changes only when it does. */
export const useSearchShowing = (): boolean =>
  useSyncExternalStore(searchShown.subscribe, () => value.shown);
