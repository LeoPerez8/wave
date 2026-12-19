/**
 * What Home's mixes read of the songs the owner knows beyond the Library and
 * the play history (Core's `mixKnownSongs`): the playlists' entries other
 * than Library songs, and the videos known now. Kept free of Expo for the
 * store tests.
 */
import { finishSteps, readPlaylistEntrySong, type MixPlaylistEntry } from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import { uniqueVideosSteps, videoIdsOf } from "./videoPages.ts";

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
const knownTrack = sql`(EXISTS (SELECT 1 FROM song_files f JOIN song_totals pt ON pt.song_id = f.song_id
    WHERE f.track_id = t.id)
  OR EXISTS (SELECT 1 FROM playlist_items pi JOIN playlists p ON p.id = pi.playlist_id
    WHERE pi.track_id = t.id AND NOT pi.deleted AND NOT p.deleted))`;

/**
 * The videos of the songs the owner knows now beyond the build's view, each
 * once, in one statement: the videos of the songs played (`song_aliases`), the YT Music entries of playlists, and the
 * downloaded songs (`tracks.video_id`) played or in a playlist. SQLite
 * deduplicates them (#1583).
 */
export const selectKnownVideos = (db: LibraryDatabase): string[] =>
  finishSteps(uniqueVideosSteps(knownVideoRows(db)));

/** What `selectKnownVideos` reads, its rows left to `uniqueVideosSteps` (#1452). */
export const knownVideoRows = (db: LibraryDatabase): { readonly videoId: unknown }[][] => [
  db.all<{ videoId: unknown }>(sql`SELECT substr(a.alias, 3) AS videoId FROM song_aliases a
      JOIN song_totals st ON st.song_id = a.song_id WHERE a.alias >= 'v:' AND a.alias < 'v;'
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
      EXISTS (SELECT 1 FROM song_aliases a JOIN song_totals st ON st.song_id = a.song_id
        WHERE a.alias = 'v:' || v)
      OR EXISTS (SELECT 1 FROM ${playlistItems} WHERE ${entryVideoId} = v AND ${liveSongEntry})
      OR EXISTS (SELECT 1 FROM tracks t WHERE t.video_id = v AND ${knownTrack})`);
  return videoIdsOf(rows);
};
