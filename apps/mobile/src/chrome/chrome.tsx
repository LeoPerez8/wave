import { inLibraryStack, tabOfPath } from "@wave/core";
import { usePathname } from "expo-router";
import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL } from "@/catalog/grid";
import { useNowPlayingShown } from "@/nowPlaying/sheet";
import { playbackState } from "@/playback/Player";
import { useIsSelecting } from "@/selection/selection";

import { PREVIEW_BAR_HEIGHT, usePreviewBarRoom } from "./previewBarRoom";
import { useSearchKeyboard } from "./searchKeyboard";

/**
 * The floating chrome: a glass tab bar and a glass mini player hovering over
 * the bottom of the screen, a cell apart. Content scrolls underneath, so lists
 * pad their bottom by `useChromeInset()` to let the last row clear it.
 */
export const chrome = {
  /** Height of the tab bar pill and the Search pill, and of Search's field on the bar's row. */
  tabBar: CELL * 8,
  /** Height of the mini player pill. */
  miniPlayer: CELL * 7,
  /** Height of the selection bar, which stands in for the tab bar and mini player while selecting. */
  selectionBar: CELL * 8,
  /** Height of the Look preview bar (#1839): the mini player's, so the two read as one stack. */
  previewBar: PREVIEW_BAR_HEIGHT,
  /** Height of Search's filter pills over its field on the bar's row (#1936): 32dp pills, 48dp to touch. */
  searchFilters: CELL * 6,
  /** Gap between the pills, and between the lowest pill and the system inset. */
  gap: CELL,
} as const;

/**
 * How far Search's field and filter pills stand over the bar's row while a list on Search is
 * selecting: the selection bar takes the row, and they stay usable a gap above it.
 */
export const SEARCH_OVER_SELECTION = chrome.selectionBar + chrome.gap;

/** `nativeID`s of the views the glass shows through (siblings of the chrome, never its parents). */
export const BACKDROP = {
  tabs: "wave-backdrop-tabs",
  library: "wave-backdrop-library",
  /** The whole app, under the dialog overlay (src/overlay/OverlayHost.tsx). */
  root: "wave-backdrop-root",
  /** DJ's grid and bottom bar, under its Adjust sheet (src/dj/DjAdjust.tsx). */
  dj: "wave-backdrop-dj",
  /** Now Playing's ground and content, under its selection bar (src/nowPlaying/NowPlayingSelectionChrome.tsx). */
  nowPlaying: "wave-backdrop-now-playing",
  /** The Lyrics view's lines, under the size pill a pinch shows (src/nowPlaying/LyricsSizePill.tsx). */
  lyrics: "wave-backdrop-lyrics",
  /** A Settings page's content, under its selection bar (src/app/settings/history.tsx). */
  settings: "wave-backdrop-settings",
} as const;

/** Whether the floating tab bar is under the screen. */
const ChromeContext = createContext(false);

/**
 * Tells the screens inside whether the floating tab bar is under them. The
 * value is a boolean, so it only changes when that does: every list on every
 * warmed tab reads it (`useChromeInset`), and a new value renders them all.
 */
export function ChromeProvider({ tabBar, children }: { tabBar: boolean; children: ReactNode }) {
  return <ChromeContext value={tabBar}>{children}</ChromeContext>;
}

/** Whether the floating tab bar is under this part of the app. */
export const useOnTabBar = (): boolean => useContext(ChromeContext);

/** Whether the screen inside is Search, with its field and filter pills on the tab bar's row. */
const SearchBarContext = createContext(false);

/**
 * Marks the Search screen's content (#1936): its lists pad for the filter
 * pills over the field as well. Only Search's lists read it, so Search showing
 * never renders the other tabs' lists.
 */
export function SearchBarRoom({ children }: { children: ReactNode }) {
  return <SearchBarContext value>{children}</SearchBarContext>;
}

/** Whether a track is loaded, so the mini player is showing. Ignores position ticks. */
const useHasNowPlaying = (): boolean =>
  useSyncExternalStore(playbackState.subscribe, () => playbackState.get().item !== null);

/** Distance from the bottom of the screen to the top of the tab bar, or to the inset without one. */
export const useTabBarTop = (): number => {
  const insets = useSafeAreaInsets();
  const tabBar = useContext(ChromeContext);
  return insets.bottom + chrome.gap + (tabBar ? chrome.tabBar + chrome.gap : 0);
};

/**
 * How far the floating chrome on the current screen reaches above the system
 * inset, for things drawn at the root (outside `ChromeProvider`), like menus.
 * Only the Look preview bar while Now Playing covers it. [previewBar] false leaves the
 * preview bar out: where the bar itself sits.
 */
export const useFloatingChromeHeight = ({ previewBar = true } = {}): number => {
  const pathname = usePathname();
  const playing = useHasNowPlaying();
  const selecting = useIsSelecting();
  const nowPlaying = useNowPlayingShown();
  const room = usePreviewBarRoom();
  return (previewBar ? room : 0) + chromeUnder(pathname, { playing, selecting, nowPlaying });
};

const chromeUnder = (
  pathname: string,
  {
    playing,
    selecting,
    nowPlaying,
  }: { readonly playing: boolean; readonly selecting: boolean; readonly nowPlaying: boolean },
): number => {
  if (nowPlaying) return 0;
  const tab = tabOfPath(pathname);
  // On Search the field and filter pills stay over the selection bar.
  if (selecting)
    return (
      chrome.gap +
      chrome.selectionBar +
      (tab === "search" ? chrome.gap + chrome.tabBar + chrome.searchFilters : 0)
    );
  // Tab screens, and screens opened inside a section tab, are drawn under the floating tab bar.
  const tabBar = tab !== null;
  const miniPlayer = playing && (tabBar || inLibraryStack(pathname));
  return (
    (tabBar ? chrome.gap + chrome.tabBar : 0) +
    // On Search the filter pills ride over the field on the bar's row (#1936).
    (tab === "search" ? chrome.searchFilters : 0) +
    (miniPlayer ? chrome.gap + chrome.miniPlayer : 0)
  );
};

/**
 * Bottom padding that lets a list's last row scroll clear of the floating
 * chrome. On Search (#1946) it clears the keyboard the field rides too, and
 * leaves out the mini player while it steps aside for the keyboard. While a
 * list selects, it clears the selection bar, and on Search the field and
 * filter pills kept over it.
 */
export const useChromeInset = (): number => {
  const insets = useSafeAreaInsets();
  const tabBarTop = useTabBarTop();
  const playing = useHasNowPlaying();
  const selecting = useIsSelecting();
  const room = usePreviewBarRoom();
  const onSearch = useContext(SearchBarContext);
  const keyboard = useSearchKeyboard(onSearch);
  // The keyboard's height counts the navigation bar, which the tab bar already sits over.
  const over = (base: number) => (keyboard.up ? Math.max(0, keyboard.height - base) : 0);
  if (selecting) {
    const selectionBar = insets.bottom + chrome.gap + chrome.selectionBar + room + CELL * 3;
    if (!onSearch) return selectionBar;
    // The field and filter pills over the selection bar, riding the keyboard over it.
    return (
      selectionBar +
      chrome.gap +
      chrome.tabBar +
      chrome.searchFilters +
      over(insets.bottom + SEARCH_OVER_SELECTION)
    );
  }
  const searchFilters = onSearch ? chrome.searchFilters : 0;
  const lift = over(insets.bottom);
  const miniPlayer = playing && !keyboard.up;
  return (
    tabBarTop +
    searchFilters +
    lift +
    (miniPlayer ? chrome.miniPlayer + chrome.gap : 0) +
    room +
    CELL * 3
  );
};
