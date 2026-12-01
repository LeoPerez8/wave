/**
 * Which playlist entry a queue entry plays (docs/spec.md, Remove from Playlist
 * while listening): a song played from a playlist is that playlist's own
 * entry, the one the play started from (`QueueContextItem`), so Remove from
 * Playlist on it removes that entry and not another copy of the song. Songs
 * that joined the queue another way (Play Next, Add to Queue, Magic Queue)
 * have none, even when the playlist holds them.
 */

import type { PlaylistPlace } from "./playlists.ts";
import type { QueueState } from "./queue.ts";

/**
 * The playlist entry the queue entry [key] plays: the playing song's, an Up
 * Next or History row's. Null when the queue doesn't play a playlist, the
 * entry didn't come from it, its item was removed from the playlist since
 * (`playlistItemsRemoved`), or the play named no items (a playlist's
 * Graveyard, which can't edit it).
 */
export const queuePlaylistPlace = (state: QueueState, key: string): PlaylistPlace | null => {
  const { context } = state;
  if (context?.kind !== "playlist" || context.id === null) return null;
  const playlistId = Number(context.id);
  if (!Number.isInteger(playlistId)) return null;
  const entry = state.entries.find((held) => held.key === key);
  if (entry?.itemId === undefined || entry.itemRemoved === true) return null;
  return { playlistId, itemId: entry.itemId };
};

/**
 * The playlist entries the queue entries [keys] play, in that order (a
 * selection of Up Next or History rows): null unless every one came from the
 * playlist, and when none is given.
 */
export const queuePlaylistPlaces = (
  state: QueueState,
  keys: readonly string[],
): PlaylistPlace[] | null => {
  if (keys.length === 0) return null;
  const places: PlaylistPlace[] = [];
  for (const key of keys) {
    const place = queuePlaylistPlace(state, key);
    if (place === null) return null;
    places.push(place);
  }
  return places;
};
