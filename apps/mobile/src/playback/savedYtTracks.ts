import {
  queueSongsWrite,
  type QueueEntry,
  type QueueWrite,
  type SavedQueueSongs,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { Storage } from "expo-sqlite/kv-store";

import type { LibraryStore, LibraryStoreError } from "@/library/LibraryStore";
import { withSyncLibraryReads } from "@/library/syncLibraryReads";

import { queueTracks, type QueueTrack } from "./queueTracks";

/**
 * YT Music songs in the queue: the details the queue keeps of them (they
 * aren't in the Library), saved with the queue so a cold start can play them
 * again (`PlaybackPersistence`), and a queue picked back up from the player can
 * load them (`Queue`). A row each in the Library database (`queue_songs`), written only when
 * they're new or changed (#2704).
 */

/**
 * Where earlier versions kept every song's details, as one JSON array, and still look for them. A
 * version from before #2704 can come back (a rolled back update): `copyForEarlierVersions`.
 */
const EARLIER_KEY = "playback.ytTracks";

type Store = Pick<LibraryStore["Service"], "saveQueue" | "savedQueueSongs">;

/** What the database holds, read once: only this module writes it. */
let saved: SavedQueueSongs<QueueTrack> | null = null;
/**
 * The details last copied for earlier versions, by track id; null until this process copies them,
 * as a kill may have left the copy behind.
 */
let copied: SavedQueueSongs<QueueTrack>["songs"] | null = null;

const savedSongs = (store: Store): SavedQueueSongs<QueueTrack> =>
  (saved ??= {
    songs: new Map(
      Effect.runSync(withSyncLibraryReads(store.savedQueueSongs)).map(({ trackId, details }) => [
        trackId,
        readTracks(`[${details}]`)[0],
      ]),
    ),
    queued: null,
  });

const readTracks = (stored: string | null): readonly QueueTrack[] => {
  if (stored === null) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed.filter(isQueueTrack) : [];
  } catch {
    return [];
  }
};

/**
 * The details saved of the YT Music songs among [trackIds]; one with nothing readable is left
 * out. One the database hasn't comes from what an earlier version saved.
 */
export const savedYtQueueTracks = (
  trackIds: readonly string[],
  store: Store,
): readonly QueueTrack[] => {
  const found = new Map<string, QueueTrack>();
  const missing = new Set(trackIds);
  const take = (track: QueueTrack | undefined): void => {
    if (track !== undefined && missing.delete(track.id)) found.set(track.id, track);
  };
  try {
    const { songs } = savedSongs(store);
    for (const trackId of trackIds) take(songs.get(trackId));
  } catch {
    // Unreadable now: the next ask reads again.
  }
  if (missing.size > 0) {
    try {
      for (const track of readTracks(Storage.getItemSync(EARLIER_KEY))) take(track);
    } catch {
      // Nothing readable from an earlier version.
    }
  }
  return [...found.values()];
};

/**
 * Saves [write] with the details of the YT Music songs in [entries] that are new or changed
 * (Core's `queueSongsWrite`). What isn't saved goes with the next save.
 */
export const saveQueueWithTracks = (
  write: QueueWrite,
  entries: readonly QueueEntry[],
  store: Store,
): Effect.Effect<void, LibraryStoreError> =>
  Effect.suspend(() => {
    let songs;
    try {
      songs = queueSongsWrite(savedSongs(store), entries, queueTracks.get());
    } catch {
      // The queue is saved all the same.
      return store.saveQueue(write);
    }
    const { changed, gone, saved: after } = songs;
    const rows = changed.map(([trackId, track]) => ({ trackId, details: JSON.stringify(track) }));
    return Effect.tap(store.saveQueue(write, { changed: rows, gone }), () =>
      Effect.sync(() => {
        saved = after;
      }),
    );
  });

/**
 * Copies the saved queue's details to where earlier versions read them, unless the last copy has
 * the same: an update rolled back then restores the whole queue. It writes every song's details, so
 * it runs as Wave leaves the screen and on saves made while it's away, never on screen. It can go
 * once no version from before #2704 can come back.
 */
export const copyForEarlierVersions = (store: Store): void => {
  try {
    const { songs, queued } = savedSongs(store);
    if (queued === null && copied !== null) return;
    // Until this process saves a queue, the saved one's songs may be in either place, so all go.
    const ids = queued ?? [
      ...songs.keys(),
      ...readTracks(Storage.getItemSync(EARLIER_KEY)).map((track) => track.id),
    ];
    const next = new Map([...ids].map((id) => [id, songs.get(id)]));
    if (copied !== null && sameSongs(copied, next)) return;
    Storage.setItemSync(EARLIER_KEY, JSON.stringify(savedYtQueueTracks([...next.keys()], store)));
    copied = next;
  } catch {
    // Left for the next time it's asked.
  }
};

const sameSongs = <T>(a: ReadonlyMap<string, T>, b: ReadonlyMap<string, T>): boolean =>
  a.size === b.size && [...b].every(([id, details]) => a.has(id) && a.get(id) === details);

const isQueueTrack = (value: unknown): value is QueueTrack => {
  if (typeof value !== "object" || value === null) return false;
  const track = value as Record<string, unknown>;
  return (
    typeof track["id"] === "string" &&
    typeof track["path"] === "string" &&
    typeof track["title"] === "string" &&
    typeof track["artist"] === "string"
  );
};
