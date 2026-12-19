/**
 * What Made for you's rules (Core's `madeForYouPlaylists`) read from the
 * Library: for Just arrived, the songs added from a moment on; for New
 * releases for you, the songs of the Library albums its releases are. Core decides
 * the window, the order and what's left out; this read only bounds what it
 * reads, so Home doesn't read the whole Library for it.
 */
import { compareAlbumTracks } from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { songRows, type TrackRow } from "./tracks.ts";

/** The Library's songs (missing ones too, as its lists show them) added at [from] or later. */
export const songsAddedSince = (db: LibraryDatabase, from: number): TrackRow[] =>
  songRows(db, "library", sql`WHERE "tracks"."added_at" >= ${from}`);

/**
 * The songs with a file on this phone of each of [albumIds], in album order
 * (Core's `compareAlbumTracks`): what a release the Library has plays. An
 * album with none is left out.
 */
export const albumsSongs = (
  db: LibraryDatabase,
  albumIds: readonly number[],
): Map<number, TrackRow[]> => {
  const albums = new Map<number, TrackRow[]>();
  if (albumIds.length === 0) return albums;
  const rows = songRows(
    db,
    "files",
    sql`WHERE "tracks"."album_id" IN (SELECT value FROM json_each(${JSON.stringify(albumIds)}))`,
  );
  for (const row of rows) {
    const songs = albums.get(row.albumId) ?? [];
    songs.push(row);
    albums.set(row.albumId, songs);
  }
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts the read's own arrays
  for (const songs of albums.values()) songs.sort(compareAlbumTracks);
  return albums;
};
