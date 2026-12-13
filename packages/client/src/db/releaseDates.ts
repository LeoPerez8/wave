import { finishSteps, readPlaylistYtSong, type YtAlbumSong } from "@wave/core";
import { and, eq, isNull, sql } from "drizzle-orm";
import { decodedValues } from "./offThreadReads.ts";
import type { LibraryDatabase } from "./database.ts";
import { playlistItems, playlists, tracks, videoIdIn } from "./schema.ts";
/**
 * A tag or owner date always wins, including one saved while the request was running. Returns
 * the song's file (null for a missing song) when the date went in, so it's written there once;
 * null when the song had a date or is gone.
 */
export const saveReleaseDate = (
  db: LibraryDatabase,
  id: number,
  date: string,
): { readonly path: string | null } | null =>
  db
    .update(tracks)
    .set({ releaseDate: date })
    .where(and(eq(tracks.id, id), isNull(tracks.releaseDate)))
    .returning({ path: tracks.path })
    .get() ?? null;

/**
 * Keeps the owner's typed [date] as the song's, whatever it had (null clears it, so the lookup
 * can find one again). Returns the song's file (null for a missing song) for the date to be
 * written there too; null when the song is gone.
 */
export const saveTypedReleaseDate = (
  db: LibraryDatabase,
  id: number,
  date: string | null,
): { readonly path: string | null } | null =>
  db
    .update(tracks)
    .set({ releaseDate: date })
    .where(eq(tracks.id, id))
    .returning({ path: tracks.path })
    .get() ?? null;

const storedVideoId = videoIdIn(playlistItems.ytSong);

/**
 * Distinct streamed YT Music songs held by live playlists that do not already have a dated
 * Library track with the same video id, read in one SQL query via `playlist_items_video_idx`
 * without opening every playlist.
 */
export const undatedStreamedPlaylistRows = (db: LibraryDatabase) =>
  decodedValues(
    db,
    sql`
    SELECT ${playlistItems.ytSong} AS ytSong
    FROM ${playlistItems}
    WHERE ${playlistItems.ytSong} IS NOT NULL
      AND NOT ${playlistItems.deleted}
      AND ${storedVideoId} IS NOT NULL AND ${storedVideoId} <> ''
      AND +${playlistItems.playlistId} IN (SELECT ${playlists.id} FROM ${playlists} WHERE NOT ${playlists.deleted})
      AND NOT EXISTS (
        SELECT 1 FROM ${tracks}
        WHERE ${tracks.videoId} = ${storedVideoId} AND ${tracks.releaseDate} IS NOT NULL
      )
    GROUP BY ${storedVideoId}
  `,
    decodePlaylistSong,
  );

const decodePlaylistSong = (row: readonly unknown[]) => readPlaylistYtSong(row[0] as string);

/** Skip a malformed entry without filtering every playlist again in each replay pass. */
export function* undatedStreamedPlaylistSteps(
  rows: readonly (YtAlbumSong | null)[],
): Generator<void, YtAlbumSong[]> {
  const songs: YtAlbumSong[] = [];
  for (const song of rows) {
    if (song !== null) songs.push(song);
    yield;
  }
  return songs;
}

export const selectUndatedStreamedPlaylistSongs = (db: LibraryDatabase): YtAlbumSong[] =>
  finishSteps(undatedStreamedPlaylistSteps(undatedStreamedPlaylistRows(db)));
