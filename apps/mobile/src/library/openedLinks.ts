import { linkPath, TAB_PATH, tabOfPath } from "@wave/core";
import { router, type Href } from "expo-router";
import { useEffect } from "react";

import { openTab } from "@/chrome/openTab";
import { WaveNative } from "@/native/waveNative";
import { leaveNowPlayingFor } from "@/nowPlaying/leaveNowPlaying";

import { currentPath } from "./routes";
import { waveLinkPath } from "./systemPath";

/** Opens the `wave://` link waiting for Wave, if any. */
const openPendingLink = (): void => {
  const link = WaveNative.takeOpenedLink();
  if (link === null) return;
  leaveNowPlayingFor(() => {
    const showing = currentPath();
    const path = linkPath(showing, waveLinkPath(link));
    const page = path.split("?")[0]!;
    const tab = tabOfPath(page);
    // A tab itself comes forward, as from a shortcut of Wave's icon.
    if (tab !== null && TAB_PATH[tab] === page) openTab(tab);
    // Over the page showing, so back returns to it: `navigate` would put one album or invite in
    // place of another. The page showing itself doesn't open twice.
    else if (page === showing) router.navigate(path as Href);
    else router.push(path as Href);
  });
};

/**
 * Opens each `wave://` link that reaches a Wave already started (an invite's notification, say).
 * Waits for [ready] (the Library's screens are up); the native inbox keeps a link that comes
 * before then. The link that started Wave comes here only if expo-router didn't take it as its first
 * screen, as before file access is granted (`routedSystemPath`). Called once, by the root layout.
 */
export const useOpenedLinks = (ready: boolean): void => {
  useEffect(() => {
    if (!ready) return;
    const subscription = WaveNative.addListener("onLinkOpened", openPendingLink);
    openPendingLink();
    return () => subscription.remove();
  }, [ready]);
};
