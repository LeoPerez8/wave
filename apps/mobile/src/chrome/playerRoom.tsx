import { makeExternalStore } from "@wave/client/externalStore";
import { usePathname } from "expo-router";
import { useLayoutEffect, useState, useSyncExternalStore } from "react";

import { playbackState } from "@/playback/Player";

/**
 * The room lists keep at their end for the mini player. It outlasts the mini player until the next
 * screen: taking it back at once would shorten the list, and jump whoever reads its end (#3310).
 */
const releases = makeExternalStore(0);
let kept = false;

const loaded = () => playbackState.get().item !== null;
const hasRoom = () => (kept = kept || loaded());
const isEmpty = () => kept && !loaded();

const subscribe = (listener: () => void) => {
  const stops = [playbackState.subscribe(listener), releases.subscribe(listener)];
  return () => {
    for (const stop of stops) stop();
  };
};

/** Whether a list still leaves room for the mini player. */
export const usePlayerRoom = (): boolean => useSyncExternalStore(subscribe, hasRoom);

/** Takes back the room of a mini player that left, at the next navigation. */
export function PlayerRoomRelease() {
  return useSyncExternalStore(subscribe, isEmpty) ? <ReleaseOnNavigation /> : null;
}

function ReleaseOnNavigation() {
  const pathname = usePathname();
  const [from] = useState(pathname);
  useLayoutEffect(() => {
    if (pathname === from || !isEmpty()) return;
    kept = false;
    releases.update((count) => count + 1);
  }, [pathname, from]);
  return null;
}
