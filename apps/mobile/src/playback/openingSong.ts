import { makeExternalStore } from "@wave/client/externalStore";
import { useEffect, useSyncExternalStore } from "react";

import { persistedSetting, sameFields } from "@/lib/persistedSetting";
import { subscribeYtMusicEnabled, ytMusicEnabled } from "@/settings/ytMusic";

import { miniCover } from "./miniPlayerSong";
import { playbackState } from "./Player";
import { subscribeQueueAndTracks } from "./playingThumbnail";

/** The mini player's song: loaded, on its way back from the last session, or none. */
export type OpeningSong = "loaded" | "awaited" | "none";

/** The song Wave was last left on, as the mini player draws it. */
interface LeftSong {
  readonly id: string;
  readonly title: string | null;
  readonly artist: string | null;
  readonly cover: string | null;
}

/** A queue that never comes back (a database that won't open) holds its song this long. */
const GIVE_UP_MS = 5_000;

const textOr = (value: unknown): string | null => (typeof value === "string" ? value : null);

const readLeftSong = (stored: string | null): LeftSong | null => {
  if (stored === null) return null;
  try {
    const { id, title, artist, cover } = JSON.parse(stored) as Record<string, unknown>;
    if (typeof id !== "string") return null;
    return { id, title: textOr(title), artist: textOr(artist), cover: textOr(cover) };
  } catch {
    return null;
  }
};

const leftSong = persistedSetting<LeftSong | null>({
  key: "playback.leftSong",
  read: readLeftSong,
  write: (song) => (song === null ? null : JSON.stringify(song)),
  equals: (a, b) => a === b || (a !== null && b !== null && sameFields(a, b)),
  // Off the turn that changes the song.
  asyncWrite: true,
});

/**
 * The saved queue takes several reads to come back, longer than Home takes to show (#3325). Until
 * it does, the mini player shows the song it was left on, so the opening lands on a whole pill.
 */
const awaited = makeExternalStore(leftSong.get());

const loaded = () => playbackState.get().item !== null;
const openingSong = (): OpeningSong =>
  loaded() ? "loaded" : awaited.get() !== null ? "awaited" : "none";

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
    const timer = setTimeout(() => awaited.set(null), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [song]);
  return song;
}

/** The song the mini player shows while its queue comes back; null once it has, or with none. */
export const useAwaitedSong = (): LeftSong | null =>
  useSyncExternalStore(awaited.subscribe, awaited.get);

/**
 * Call once the launch's restore is over: with nothing restored the wait ends, else its song ends
 * it. From then on it keeps, for the next opening, the song the queue is on.
 */
export const followQueueForOpening = (queue: {
  readonly get: () => { readonly entries: readonly unknown[] };
  readonly subscribe: (listener: () => void) => () => void;
}): (() => void) => {
  const follow = () => {
    const queued = queue.get().entries.length > 0;
    const { item } = playbackState.get();
    if (!queued) leftSong.set(null);
    else if (item !== null)
      leftSong.set({
        id: item.id,
        title: item.title,
        artist: item.artist,
        cover: miniCover(item, ytMusicEnabled()) ?? null,
      });
    if (!queued || item !== null) awaited.set(null);
  };
  follow();
  const stops = [
    queue.subscribe(follow),
    playbackState.subscribe(follow),
    // A streamed song's cover is cached after it starts.
    subscribeQueueAndTracks(follow),
    subscribeYtMusicEnabled(follow),
  ];
  return () => {
    for (const stop of stops) stop();
  };
};
