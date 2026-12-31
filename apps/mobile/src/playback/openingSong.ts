import { makeExternalStore } from "@wave/client/externalStore";
import { useEffect, useSyncExternalStore } from "react";

import { persistedSetting } from "@/lib/persistedSetting";

import { playbackState } from "./Player";

/** The mini player's song: loaded, on its way back from the last session, or none. */
export type OpeningSong = "loaded" | "awaited" | "none";

/** A queue that never comes back (a database that won't open) holds the empty pill this long. */
const GIVE_UP_MS = 5_000;

/** Whether Wave was last left with a queue. */
const leftQueued = persistedSetting<boolean>({
  key: "playback.leftQueued",
  read: (stored) => stored === "1",
  write: (queued) => (queued ? "1" : null),
});

/**
 * The saved queue takes several reads to come back, longer than Home takes to show (#3325). Until
 * it does, the mini player keeps its place, so the opening has where to land.
 */
const awaited = makeExternalStore(leftQueued.get());

const loaded = () => playbackState.get().item !== null;
const openingSong = (): OpeningSong => (loaded() ? "loaded" : awaited.get() ? "awaited" : "none");

const subscribe = (listener: () => void) => {
  const stops = [playbackState.subscribe(listener), awaited.subscribe(listener)];
  return () => {
    for (const stop of stops) stop();
  };
};

export function useOpeningSong(): OpeningSong {
  const song = useSyncExternalStore(subscribe, openingSong);
  useEffect(() => {
    if (song !== "awaited") return;
    const timer = setTimeout(() => awaited.set(false), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [song]);
  return song;
}

/**
 * Call once the launch's restore is over: with nothing restored the wait ends, else its song ends
 * it. From then on it keeps, for the next opening, whether there is a queue.
 */
export const followQueueForOpening = (queue: {
  readonly get: () => { readonly entries: readonly unknown[] };
  readonly subscribe: (listener: () => void) => () => void;
}): (() => void) => {
  const follow = () => {
    const queued = queue.get().entries.length > 0;
    leftQueued.set(queued);
    if (!queued || loaded()) awaited.set(false);
  };
  follow();
  const stops = [queue.subscribe(follow), playbackState.subscribe(follow)];
  return () => {
    for (const stop of stops) stop();
  };
};
