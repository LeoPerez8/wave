/**
 * What Made for you's rules (Core's `madeForYouPlaylists`) read from the
 * Library. Core decides the windows, the picks, the order and what's left
 * out; these reads only bound what Home reads, so it never reads the whole
 * Library's rows for them:
 * - New releases for you: the songs of the Library albums its releases are.
 * - Just arrived: the songs added from a moment on.
 * - Forgotten favorites and Never played: one light row per song either rule
 *   can pick (Core's `MadeForYouListening`: the song's counted totals as Stats
 *   keeps them, its star), then the full rows of the at most 100 they picked.
 * - Throwbacks: the counted plays inside its steps' weeks only (a streamed
 *   song's with its YT Music song), then the full rows of the Library songs
 *   a step picked, 25 at most.
 */
import {
  compareAlbumTracks,
  type MadeForYouListening,
  type SmartSong,
  type ThrowbackPlay,
} from "@wave/core";
import { sql, type SQL } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { songFileSql, songVideoSql } from "./songs.ts";
import { streamedSongsOf } from "./streamedSongs.ts";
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
  for (const songs of albums.values()) songs.sort(compareAlbumTracks);
  return albums;
};

/**
 * Each Library song's light row, [where] narrowing them; its counted plays
 * only with [plays] (the owner's rules), so phase 1's read stays as it was.
 */
const listeningRows = (
  db: LibraryDatabase,
  today: number,
  where: SQL,
  plays = false,
): Omit<SmartSong, "countedPlays">[] =>
  db
    .all<{
      id: number;
      addedAt: number;
      recordingKey: string | null;
      lastCountedAt: number | null;
      countedBeforeToday: number;
      starredAt: number | null;
      durationMs: number;
    }>(
      sql`SELECT t.id AS "id", t.added_at AS "addedAt", t.recording_key AS "recordingKey",
        c.last_counted_at AS "lastCountedAt",
        (c.last_counted_at IS NOT NULL AND (c.last_counted_at < ${today} OR EXISTS (
          SELECT 1 FROM play_events AS p WHERE p.song_id = f.song_id AND p.started_at < ${today}
            AND p.counted = 1 AND NOT p.removed))) AS "countedBeforeToday",
        s.added_at AS "starredAt", t.duration_ms AS "durationMs"
        ${plays ? sql`, coalesce(c.counted_plays, 0) AS "countedPlays"` : sql``}
      FROM tracks AS t
      LEFT JOIN song_files AS f ON f.track_id = t.id
      LEFT JOIN song_totals AS c ON c.song_id = f.song_id AND c.counted_plays > 0
      LEFT JOIN song_stars AS s ON s.song_id = f.song_id AND s.deleted = 0
      ${where}`,
    )
    .map((row) => ({ ...row, countedBeforeToday: row.countedBeforeToday === 1 }));

/**
 * Each Library song's listening (missing songs too) that Forgotten favorites
 * or Never played can pick: those with no counted play before [today] (local
 * midnight, Core's `madeForYouToday`) and favorites whose last activity
 * started before [forgottenBefore] (Core's `forgottenFavoritesBefore`). The
 * counted totals are the song's (`song_totals`: every file's, its streams',
 * imported and other phones' plays), as Stats counts them. One statement; a
 * song played today looks for an earlier counted play through its plays'
 * index.
 */
export const madeForYouListening = (
  db: LibraryDatabase,
  today: number,
  forgottenBefore: number,
): MadeForYouListening[] =>
  listeningRows(
    db,
    today,
    sql`WHERE c.last_counted_at IS NULL OR c.last_counted_at >= ${today}
        OR (s.song_id IS NOT NULL AND c.last_counted_at < ${forgottenBefore})`,
  ).map(({ durationMs: _, ...row }) => row);

/**
 * Every Library song's listening (missing songs too) as `madeForYouListening`
 * reads it, with its length and its counted plays (`song_totals`, as Stats
 * counts them; 0 for none) for Most and Least played: what a smart playlist
 * with the owner's rules (Core's `SmartSong`) picks from, and the editor
 * counts. One statement, read once, then filtered in Core.
 */
export const smartPlaylistSongs = (db: LibraryDatabase, today: number): SmartSong[] =>
  listeningRows(db, today, sql``, true) as SmartSong[];

/** The full rows of the Library songs [ids] (missing ones too), in no particular order. */
export const madeForYouRows = (db: LibraryDatabase, ids: readonly number[]): TrackRow[] =>
  ids.length === 0
    ? []
    : songRows(
        db,
        "library",
        sql`WHERE "tracks"."id" IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`,
      );

/**
 * Throwbacks' plays: the counted plays started inside one of [windows] (Core's
 * `throwbackWindows`), as Stats counts them (Wave's, other phones' and
 * BlackPlayer's imported ones), each a play of its song: its Library file
 * when the song has one, else the YT Music song it last streamed as (Stats'
 * `songVideoSql`, then the queued song or snapshot its plays kept). Plays
 * recovered from the old stream counter are left out: their dates are spread
 * between its first and last play, too rough for a week. A play of a song
 * with neither file nor stream is left out too. Core decides which count for
 * which step. One statement over the plays' time index, never the whole
 * history, then the streamed songs of those weeks' videos.
 */
export const throwbackPlays = (
  db: LibraryDatabase,
  windows: readonly { readonly start: number; readonly end: number }[],
): ThrowbackPlay[] => {
  if (windows.length === 0) return [];
  const inside = sql.join(
    windows.map(
      (window) => sql`(p.started_at >= ${window.start} AND p.started_at < ${window.end})`,
    ),
    sql` OR `,
  );
  const rows = db.all<{
    id: number | null;
    addedAt: number | null;
    videoId: string | null;
    at: number;
    imported: number | null;
  }>(
    sql`SELECT t.id AS "id", t.added_at AS "addedAt",
        CASE WHEN t.id IS NULL THEN coalesce(${songVideoSql(sql`p.song_id`)}, p.video_id) END
          AS "videoId",
        p.started_at AS "at", p.imported_from = 'blackplayer' AS "imported"
      FROM play_events AS p
      LEFT JOIN tracks AS t ON t.id = ${songFileSql(sql`p.song_id`)}
      WHERE p.counted = 1 AND NOT p.removed AND (p.imported_from IS NULL OR p.imported_from = 'blackplayer')
        AND (${inside})`,
  );
  const streams = streamedSongsOf(
    db,
    rows.flatMap((row) => (row.id === null && row.videoId !== null ? [row.videoId] : [])),
  );
  return rows.flatMap((row): ThrowbackPlay[] => {
    const imported = row.imported === 1;
    if (row.id !== null && row.addedAt !== null)
      return [{ id: row.id, addedAt: row.addedAt, at: row.at, imported }];
    const stream = row.videoId === null ? undefined : streams.get(row.videoId);
    return stream === undefined ? [] : [{ stream, at: row.at, imported }];
  });
};

/** When the oldest counted play started (Throwbacks' last step), or null with none. */
export const oldestCountedPlayAt = (db: LibraryDatabase): number | null =>
  db.get<{ at: number }>(
    sql`SELECT started_at AS "at" FROM play_events WHERE counted = 1 AND NOT removed
      ORDER BY started_at LIMIT 1`,
  )?.at ?? null;
