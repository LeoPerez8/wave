import {
  PINNED_PLAYLISTS_SETTING,
  PLAYLIST_ORDER_SETTING,
  keepPinnedPlaylists,
  moveShownPlaylist as moveShown,
  parsePinnedPlaylists,
  parsePlaylistOrder,
  pinPlaylist,
  samePlaylistOrder,
  showPlaylists,
  storedPinnedPlaylists,
  storedPlaylistOrder,
  type PlaylistOrder,
  type ShownPlaylists,
} from "@wave/core";
import * as Effect from "effect/Effect";

import { persistedSetting } from "@/lib/persistedSetting";

import type { LibraryStore, LibraryStoreError } from "./LibraryStore";
import type { PlaylistRow } from "@wave/client";

/**
 * The Playlists list's order (Core's `playlistSort.ts`): the sort, and the
 * owner's own order for Custom. Kept on this phone; it doesn't sync. Free of
 * screens and queries, so Android Auto's service reads it too.
 */
export const playlistOrder = persistedSetting<PlaylistOrder>({
  key: PLAYLIST_ORDER_SETTING,
  read: parsePlaylistOrder,
  write: storedPlaylistOrder,
  equals: samePlaylistOrder,
});

/**
 * The playlists pinned to the top of the list, by id. Kept beside the order, on this phone; it
 * doesn't sync. First read as the playlists are at app start (`dropGonePins`), so opening the
 * list finds it in memory.
 */
export const pinnedPlaylists = persistedSetting<readonly number[]>({
  key: PINNED_PLAYLISTS_SETTING,
  read: parsePinnedPlaylists,
  write: storedPinnedPlaylists,
});

/** Pins the playlist [id] to the top of the list, or unpins it. */
export const setPlaylistPinned = (id: number, pinned: boolean): void =>
  pinnedPlaylists.set(pinPlaylist(pinnedPlaylists.get(), id, pinned));

/**
 * Forgets the pins of playlists that are gone: not among [playlists], every one there is now,
 * nor [undoable] (deleted, their toast still offering Undo).
 */
export const dropGonePins = (
  playlists: readonly PlaylistRow[],
  undoable: ReadonlySet<number>,
): void => pinnedPlaylists.set(keepPinnedPlaylists(pinnedPlaylists.get(), playlists, undoable));

/** No playlist played yet, or Recently Played not asked for. */
export const NEVER_PLAYED: ReadonlyMap<number, number> = new Map();

/** Every playlist as the Playlists list shows them, read now (Android Auto's Playlists). */
export const sortedPlaylists = (
  store: LibraryStore["Service"],
): Effect.Effect<readonly PlaylistRow[], LibraryStoreError> =>
  Effect.gen(function* () {
    const playlists = yield* store.listPlaylists;
    const { sort, order } = playlistOrder.get();
    const lastPlayed = sort === "played" ? yield* store.playlistsLastPlayed : NEVER_PLAYED;
    return showPlaylists(playlists, { sort, order, lastPlayed }, pinnedPlaylists.get()).playlists;
  });

/**
 * Moves the playlist at [from] of the list [shown] to [to], inside its own group (the pinned
 * ones, or the rest), switching the list to Custom from the order on screen. False when it
 * moves nothing.
 */
export const moveShownPlaylist = (
  shown: ShownPlaylists<PlaylistRow>,
  from: number,
  to: number,
): boolean => {
  const moved = moveShown(shown, from, to);
  if (moved === null) return false;
  playlistOrder.set(moved);
  return true;
};
