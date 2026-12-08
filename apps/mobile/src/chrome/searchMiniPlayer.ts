import { searchBar } from "@wave/core";

import { useTabBar } from "@/settings/tabBar";

import { chrome, useOnTabBar } from "./chrome";
import { useSearchKeyboard } from "./searchKeyboard";
import { searchShown, useSearchShowing } from "./searchShown";

export interface MiniPlayerPlace {
  /** Whether the mini player shows. */
  readonly shown: boolean;
  /** How much higher than over the tab bar it sits. */
  readonly lift: number;
}

/**
 * Whether Search's field and filter pills are on the tab bar's row under this
 * part of the app (#1936): Search shows, it's on the bar, and the bar is
 * under it. A screen pushed over the tabs from Search has no bar, so nothing
 * there makes room for the strip.
 */
export const useSearchOnBar = (): boolean => {
  const bar = useTabBar();
  const showing = useSearchShowing();
  const onTabBar = useOnTabBar();
  return showing && onTabBar && bar.includes("search");
};

/**
 * Where the mini player goes, given whether a track is [loaded]. Over the tab
 * bar on Search (#1936) it sits above the filter pills, and steps aside while
 * the keyboard is up, from the moment it starts opening until it has closed
 * (Core's `searchBar`, #1946); anywhere else it shows whenever a track is
 * loaded. The keyboard is heard only on Search.
 */
export const useMiniPlayerPlace = (loaded: boolean): MiniPlayerPlace => {
  const bar = useTabBar();
  const onSearch = useSearchOnBar();
  const keyboard = useSearchKeyboard(onSearch).up;
  if (!onSearch) return { shown: loaded, lift: 0 };
  const { miniPlayer } = searchBar({ bar, before: searchShown.get().before, keyboard, loaded });
  return { shown: miniPlayer, lift: chrome.searchFilters };
};
