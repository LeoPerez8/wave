import { router, type Href } from "expo-router";
import { useEffect } from "react";

import { WaveNative } from "@/native/waveNative";
import { leaveNowPlayingFor } from "@/nowPlaying/leaveNowPlaying";

import { waveLinkPath } from "./systemPath";

/** Opens the `wave://` link waiting for Wave, if any. */
const openPendingLink = (): void => {
  const link = WaveNative.takeOpenedLink();
  if (link !== null) leaveNowPlayingFor(() => router.navigate(waveLinkPath(link) as Href));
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
