import { inLibraryStack, tabOfPath } from "@wave/core";
import { usePathname } from "expo-router";
import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, twoLineRowHeight } from "@/catalog/grid";
import { useNowPlayingShown } from "@/nowPlaying/sheet";
import { playbackState } from "@/playback/Player";
import { useIsSelecting } from "@/selection/selection";

import { usePlayerRoom } from "./playerRoom";
import { PREVIEW_BAR_HEIGHT, usePreviewBarRoom } from "./previewBarRoom";

/**
 * The floating chrome: a glass tab bar and a glass mini player hovering over
 * the bottom of the screen, a cell apart. Content scrolls underneath, so lists
 * pad their bottom by `useChromeInset()` to let the last row clear it.
 */
export const chrome = {
  /** Height of the tab bar pill and the Search pill. */
  tabBar: CELL * 8,
  /** Height of the selection bar, which stands in for the tab bar and mini player while selecting. */
  selectionBar: CELL * 8,
  /** Height of the Look preview bar (#1839): the mini player's at font scale 1, so the two read as one stack. */
  previewBar: PREVIEW_BAR_HEIGHT,
  /** Gap between the pills, and between the lowest pill and the system inset. */
  gap: CELL,
} as const;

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

/** Whether a track is loaded, so the mini player is showing. Ignores position ticks. */
export const useHasNowPlaying = (): boolean =>
  useSyncExternalStore(playbackState.subscribe, () => playbackState.get().item !== null);

/** Height of the mini player pill: its title and artist's row, taller at larger text (#2637). */
export const useMiniPlayerHeight = (): number => twoLineRowHeight(useWindowDimensions().fontScale);

/** Whether the floating tab bar is under the current screen. */
export const useOverTabBar = (): boolean => useContext(ChromeContext);

/** Distance from the bottom of the screen to the top of the tab bar, or to the inset without one. */
export const useTabBarTop = (): number => {
  const insets = useSafeAreaInsets();
  const tabBar = useOverTabBar();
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
  const miniPlayerHeight = useMiniPlayerHeight();
  return (
    (previewBar ? room : 0) +
    chromeUnder(pathname, { playing, selecting, nowPlaying, miniPlayerHeight })
  );
};

const chromeUnder = (
  pathname: string,
  {
    playing,
    selecting,
    nowPlaying,
    miniPlayerHeight,
  }: {
    readonly playing: boolean;
    readonly selecting: boolean;
    readonly nowPlaying: boolean;
    readonly miniPlayerHeight: number;
  },
): number => {
  if (nowPlaying) return 0;
  if (selecting) return chrome.gap + chrome.selectionBar;
  // Tab screens, and screens opened inside a section tab, are drawn under the floating tab bar.
  const tabBar = tabOfPath(pathname) !== null;
  const miniPlayer = playing && (tabBar || inLibraryStack(pathname));
  return (
    (tabBar ? chrome.gap + chrome.tabBar : 0) + (miniPlayer ? chrome.gap + miniPlayerHeight : 0)
  );
};

/** Bottom padding that lets a list's last row scroll clear of the floating chrome. */
export const useChromeInset = (): number => {
  const insets = useSafeAreaInsets();
  const tabBarTop = useTabBarTop();
  const playing = usePlayerRoom();
  const selecting = useIsSelecting();
  const room = usePreviewBarRoom();
  const miniPlayerHeight = useMiniPlayerHeight();
  // Shrinking the scroll range under a finger at the end of the list would move the last song.
  const normal = tabBarTop + (playing ? miniPlayerHeight + chrome.gap : 0);
  const selection = insets.bottom + chrome.gap + chrome.selectionBar;
  return (selecting ? Math.max(normal, selection) : normal) + room + CELL * 3;
};
