import { useEffect } from "react";
import { AppState } from "react-native";

import { openTab } from "@/chrome/openTab";
import { shuffleAllFavorites } from "@/library/playFavorites";
import { currentPath } from "@/library/routes";
import { router } from "@/lib/timingRouter";
import { WaveNative } from "@/native/waveNative";
import { leaveNowPlayingFor } from "@/nowPlaying/leaveNowPlaying";
import { dismissAllOverlays } from "@/overlay/overlay";
import { savedQueueSettled } from "@/playback/PlaybackPersistence";
import { requestSearchFocus } from "@/search/focusRequest";
import { endSelection } from "@/selection/selection";
import { getTabBar } from "@/settings/tabBar";
import { closeSongShare } from "@/share/songShare";

/**
 * Runs [navigate] with nothing left over the page it opens: no card, share sheet, Now Playing or
 * selection bar, whose songs would be in the tab left behind.
 */
const openInSight = (navigate: () => void): void => {
  endSelection();
  dismissAllOverlays();
  closeSongShare();
  leaveNowPlayingFor(navigate);
};

/** The Search tab with the keyboard up, as a tap on the tab opens it. */
const search = (): void =>
  openInSight(() => {
    requestSearchFocus();
    openTab("search");
  });

const FAVORITES_PAGE = "/library/favorites";

/** Favorites where the owner has it: its tab, else its Library page. */
const openFavorites = (): void =>
  openInSight(() => {
    if (getTabBar().includes("favorites")) openTab("favorites");
    else if (currentPath() !== FAVORITES_PAGE) router.navigate(FAVORITES_PAGE);
  });

/** A second pick this soon after the first is the same request: a double tap on the shortcut. */
const REPEAT_MS = 1000;

let starting = false;
let startedAt = -Infinity;

/**
 * Favorites' Shuffle, once the last session's queue is back; Favorites when nothing can play. A
 * Recap, whose music borrows the queue, closes for it.
 */
const shuffleFavorites = async (): Promise<void> => {
  if (starting || performance.now() - startedAt < REPEAT_MS) return;
  starting = true;
  startedAt = performance.now();
  try {
    await savedQueueSettled;
    if (currentPath().startsWith("/recap/")) router.back();
    if (!(await shuffleAllFavorites())) openFavorites();
  } finally {
    starting = false;
  }
};

/** Runs the shortcut waiting for Wave, if any, once Wave is in front: a hidden field gets no keyboard. */
const runPending = (): void => {
  if (AppState.currentState !== "active") return;
  const shortcut = WaveNative.takeLauncherShortcut();
  if (shortcut === "search") search();
  else if (shortcut === "shuffleFavorites") void shuffleFavorites();
};

/**
 * Runs the Search and Shuffle Favorites shortcuts of Wave's icon (`LauncherShortcut.kt`), the one
 * that started Wave and any since. Waits for [ready] (the Library's screens are up) and for the
 * foreground; the native inbox keeps the latest one until then and hands it over once. Called
 * once, by the root layout.
 */
export const useLauncherShortcuts = (ready: boolean): void => {
  useEffect(() => {
    if (!ready) return;
    const subscription = WaveNative.addListener("onLauncherShortcut", runPending);
    const foreground = AppState.addEventListener("change", runPending);
    runPending();
    return () => {
      subscription.remove();
      foreground.remove();
    };
  }, [ready]);
};
