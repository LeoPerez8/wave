/**
 * What Home's mixes read of the songs the owner knows beyond the Library and
 * the play history (Core's `mixKnownSongs`): the YT Music songs streamed
 * before streamed plays were recorded (`schema.streamedSongs`, known songs
 * only) and the playlists' entries other than Library songs. Kept free of
 * Expo for the store tests.
 */
import {
  finishSteps,
  readPlaylistEntrySong,
  readPlaylistYtSong,
  writePlaylistYtSong,
  type MixPlaylistEntry,
  type StreamedSong,
  type YtAlbumSong,
} from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import { uniqueVideosSteps, videoIdsOf } from "./videoPages.ts";

/**
 * Notes that the owner started streaming [song] at [at]: once more, and first
 * then if never before. The old counter, as Wave kept it before streamed plays
 * were recorded; Wave no longer writes it (the tests seed old databases with it).
 */
export const noteStreamedSong = (db: LibraryDatabase, song: YtAlbumSong, at: number): void => {
  const t = schema.streamedSongs;
  db.insert(t)
    .values({
      videoId: song.videoId,
      song: writePlaylistYtSong(song),
      plays: 1,
      firstPlayedAt: at,
      lastPlayedAt: at,
    })
    .onConflictDoUpdate({
      target: t.videoId,
      set: {
        song: writePlaylistYtSong(song),
        plays: sql`${t.plays} + 1`,
        lastPlayedAt: sql`max(${t.lastPlayedAt}, ${at})`,
        firstPlayedAt: sql`min(${t.firstPlayedAt}, ${at})`,
      },
    })
    .run();
};

/** Every song the owner streamed; one that can't be read is left out. */
export const selectStreamedSongs = (db: LibraryDatabase): StreamedSong[] =>
  db
    .select()
    .from(schema.streamedSongs)
    .all()
    .flatMap((row) => {
      const song = readPlaylistYtSong(row.song);
      return song === null ? [] : [{ song, plays: row.plays, firstPlayedAt: row.firstPlayedAt }];
    });

/**
 * The entries of the owner's playlists (not deleted) that aren't Library
 * songs: YT Music, unsearched and unavailable entries, with when each was
 * added. One that can't be read is left out.
 */
export const selectPlaylistedSongs = (db: LibraryDatabase): MixPlaylistEntry[] =>
  db
    .all<{ song: string; addedAt: number }>(
      sql`SELECT pi.yt_song AS song, pi.added_at AS addedAt
        FROM playlist_items pi JOIN playlists p ON p.id = pi.playlist_id
        WHERE pi.yt_song IS NOT NULL AND NOT pi.deleted AND NOT p.deleted
        ORDER BY pi.id`,
    )
    .flatMap((row) => {
      const song = readPlaylistEntrySong(row.song);
      return song === null ? [] : [{ song, addedAt: row.addedAt }];
    });

const { playlistItems, playlists } = schema;

/** A playlist entry's video id, written as `playlist_items_video_idx` indexes it. */
const entryVideoId = schema.videoIdIn(playlistItems.ytSong);

/** Entries of the owner's playlists holding a YT Music song: not removed, their playlist not deleted. */
const liveSongEntry = sql`${playlistItems.ytSong} IS NOT NULL AND NOT ${playlistItems.deleted}
  AND ${playlistItems.playlistId} IN (SELECT ${playlists.id} FROM ${playlists} WHERE NOT ${playlists.deleted})`;

/** Whether the downloaded song [t] is known: played, or in a playlist of the owner's. */
const knownTrack = sql`(EXISTS (SELECT 1 FROM play_totals pt WHERE pt.track_id = t.id)
  OR EXISTS (SELECT 1 FROM playlist_items pi JOIN playlists p ON p.id = pi.playlist_id
    WHERE pi.track_id = t.id AND NOT pi.deleted AND NOT p.deleted))`;

/**
 * The videos of the songs the owner knows now beyond the build's view, each
 * once, in one statement: the songs streamed (since plays are recorded, and
 * by the counter from before), the YT Music entries of playlists, and the
 * downloaded songs (`tracks.video_id`) played or in a playlist. SQLite
 * deduplicates them (#1583).
 */
export const selectKnownVideos = (db: LibraryDatabase): string[] =>
  finishSteps(uniqueVideosSteps(knownVideoRows(db)));

/** What `selectKnownVideos` reads, its rows left to `uniqueVideosSteps` (#1452). */
export const knownVideoRows = (db: LibraryDatabase): { readonly videoId: unknown }[][] => [
  db.all<{ videoId: unknown }>(sql`SELECT video_id AS videoId FROM streamed_songs
    UNION SELECT video_id FROM streamed_totals
    UNION SELECT ${entryVideoId} FROM ${playlistItems} WHERE ${liveSongEntry}
    UNION SELECT t.video_id FROM tracks t WHERE t.video_id IS NOT NULL AND ${knownTrack}`),
];

/**
 * Which of [videoIds] the owner knows (`selectKnownVideos`), each once, in no
 * particular order: one statement whose rows are the hits, each source asked
 * through its index for just those videos (#1583). A re-blend leaves the
 * mixes' new songs among them out, with no network (Core's `discoverMixKeep`).
 */
export const selectKnownAmong = (db: LibraryDatabase, videoIds: readonly string[]): string[] => {
  if (videoIds.length === 0) return [];
  const rows = db.all<{ videoId: unknown }>(sql`
    WITH wanted(v) AS (SELECT DISTINCT value FROM json_each(${JSON.stringify(videoIds)}))
    SELECT v AS videoId FROM wanted WHERE
      EXISTS (SELECT 1 FROM streamed_songs WHERE video_id = v)
      OR EXISTS (SELECT 1 FROM streamed_totals WHERE video_id = v)
      OR EXISTS (SELECT 1 FROM ${playlistItems} WHERE ${entryVideoId} = v AND ${liveSongEntry})
      OR EXISTS (SELECT 1 FROM tracks t WHERE t.video_id = v AND ${knownTrack})`);
  return videoIdsOf(rows);
};
