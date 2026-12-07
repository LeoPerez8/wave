import type { TabBarTab } from "@wave/core";
import { useSyncExternalStore } from "react";

/**
 * Whether the Search tab is showing, and the tab shown before it (#1936): the
 * tab bar then draws Search's field and a round pill leading back. Only a
 * change of the boolean renders the bar, never every navigation.
 */

let shown = false;
let before: TabBarTab | null = null;
const listeners = new Set<() => void>();

/** The tabs layout reports the tab showing (null for a screen pushed over the tabs). */
export function followShownTab(tab: TabBarTab | null): void {
  const search = tab === "search";
  if (!search && tab !== null) before = tab;
  if (search === shown) return;
  shown = search;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useSearchShown = (): boolean => useSyncExternalStore(subscribe, () => shown);

/** The tab shown before Search, or null when Search was the first tab reached. */
export const tabBeforeSearch = (): TabBarTab | null => before;
