import {
  currentEntry,
  playingPlaylistItem,
  type MixedSong,
  type QueueContext,
  type QueueState,
  type YtSong,
} from "@wave/core";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

import type { SongRow } from "@wave/client";

import { playPage } from "./actions";
import { playbackState, type PlaybackState } from "./Player";
import { queueState, upNextReshuffles } from "./Queue";
import { queuedYtSong, queueTracks } from "./queueTracks";
import * as Effect from "effect/Effect";
import { subscribeAll } from "@wave/client/externalStore";
import { useSightedSelector, useSightedStore } from "@/lib/screenSight";
import { useStoreSelector } from "@/lib/storeSelector";
import { LibraryStore } from "@/library/LibraryStore";

import { appRuntime } from "@/library/runtime";
import {
  onDownloadedRecording,
  onSavedRecordings,
  onLibraryChange,
} from "@/library/libraryChanges";
import { createPlayingIds } from "./playingIds";

export const usePlayback = (): PlaybackState =>
  useSyncExternalStore(playbackState.subscribe, playbackState.get);

/** Whether the player is playing (or about to, once buffered); position ticks don't re-render. */
export const usePlayWhenReady = (): boolean =>
  useSyncExternalStore(playbackState.subscribe, () => playbackState.get().playWhenReady);

export const useQueue = (): QueueState =>
  useSyncExternalStore(queueState.subscribe, queueState.get);

const shuffleOf = (queue: QueueState): boolean => queue.shuffle;
const repeatOf = (queue: QueueState): QueueState["repeat"] => queue.repeat;
const upNextCountOf = (queue: QueueState): number => queue.entries.length - queue.index - 1;
const contextOf = (queue: QueueState): QueueState["context"] => queue.context;

/** Whether the queue shuffles; other queue changes don't re-render (#1423). */
export const useQueueShuffle = (): boolean => useStoreSelector(queueState, shuffleOf);
/** The queue's repeat mode; other queue changes don't re-render. */
export const useQueueRepeat = (): QueueState["repeat"] => useStoreSelector(queueState, repeatOf);
/** How many songs come after the current one; other queue changes don't re-render. */
export const useUpNextCount = (): number => useStoreSelector(queueState, upNextCountOf);
/** What the queue was started from; other queue changes don't re-render. */
export const useQueueContext = (): QueueState["context"] => useStoreSelector(queueState, contextOf);

/** How many times a shuffle toggle or a kind picked reordered Up Next (`upNextReshuffles`). */
export const useUpNextReshuffles = (): number =>
  useSyncExternalStore(upNextReshuffles.subscribe, upNextReshuffles.get);

/** The track id of the current queue entry, if any (for highlighting the playing row). */
export const useCurrentTrackId = (): string | null =>
  useSyncExternalStore(queueState.subscribe, () => currentEntry(queueState.get())?.trackId ?? null);

const playingIds = createPlayingIds({
  target: {
    get: () => {
      const id = currentEntry(queueState.get())?.trackId ?? null;
      const track = id === null ? undefined : queueTracks.get().get(id);
      return { id, song: track === undefined ? null : queuedYtSong(track) };
    },
    subscribe: subscribeAll(queueState, queueTracks),
  },
  read: (song) =>
    appRuntime.runPromise(Effect.flatMap(LibraryStore, (store) => store.matchingSong(song))),
  onDownload: onDownloadedRecording,
  onSavedRecordings,
  onLibraryChange,
});

/**
 * All row identities of the playing recording, shared across retained list
 * screens. A screen out of sight doesn't follow them (`useSightedStore`).
 */
export const useCurrentPlayingIds = (): ReadonlySet<string> =>
  useSightedStore(playingIds.subscribe, playingIds.get);

/**
 * The item of playlist [playlistId] now playing (Core's `playingPlaylistItem`), null when the
 * queue plays none of its own; other queue changes don't re-render, nor any while out of sight.
 */
export const useCurrentPlaylistItem = (playlistId: number | null): number | null => {
  const itemOf = useCallback(
    (queue: QueueState) => playingPlaylistItem(queue, playlistId),
    [playlistId],
  );
  return useSightedSelector(queueState, itemOf);
};

/**
 * Play / Shuffle for a screen's songs, which may still be loading (a screen
 * shows its header before its query is done): pressed before they're read
 * ([songs] undefined), it plays them as soon as they are. What plays is
 * `playPage`'s: the mixed list in an integrated view, else the Library's songs.
 */
export const usePlayPage = (
  songs: readonly MixedSong<YtSong, SongRow>[] | undefined,
  context: QueueContext,
): ((shuffle: boolean) => void) => {
  /** The press waiting for the songs: shuffle or not; null for none. */
  const pending = useRef<boolean | null>(null);
  useEffect(() => {
    const shuffle = pending.current;
    if (songs === undefined || shuffle === null) return;
    pending.current = null;
    if (songs.length > 0) void playPage(songs, undefined, context, { shuffle });
  }, [songs, context]);
  return (shuffle) => {
    if (songs === undefined) pending.current = shuffle;
    else void playPage(songs, undefined, context, { shuffle });
  };
};
