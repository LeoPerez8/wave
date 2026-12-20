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
 * - Throwbacks: the counted plays inside its steps' weeks only, then the full
 *   rows of the 25 a step picked.
 */
import { compareAlbumTracks, type MadeForYouListening, type ThrowbackPlay } from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { songFileSql } from "./songs.ts";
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
  db
    .all<{
      id: number;
      addedAt: number;
      recordingKey: string | null;
      lastCountedAt: number | null;
      countedBeforeToday: number;
      starredAt: number | null;
    }>(
      sql`SELECT t.id AS "id", t.added_at AS "addedAt", t.recording_key AS "recordingKey",
        c.last_counted_at AS "lastCountedAt",
        (c.last_counted_at IS NOT NULL AND (c.last_counted_at < ${today} OR EXISTS (
          SELECT 1 FROM play_events AS p WHERE p.song_id = f.song_id AND p.started_at < ${today}
            AND p.counted = 1))) AS "countedBeforeToday",
        s.added_at AS "starredAt"
      FROM tracks AS t
      LEFT JOIN song_files AS f ON f.track_id = t.id
      LEFT JOIN song_totals AS c ON c.song_id = f.song_id AND c.counted_plays > 0
      LEFT JOIN song_stars AS s ON s.song_id = f.song_id AND s.deleted = 0
      WHERE c.last_counted_at IS NULL OR c.last_counted_at >= ${today}
        OR (s.song_id IS NOT NULL AND c.last_counted_at < ${forgottenBefore})`,
    )
    .map((row) => ({ ...row, countedBeforeToday: row.countedBeforeToday === 1 }));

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
 * Throwbacks' plays: the counted plays (Wave's, imported and other phones')
 * started inside one of [windows] (Core's `throwbackWindows`), each as a play
 * of its song's Library file; a play of a song the Library lacks is left out.
 * Core decides which count for which step. One statement over the plays'
 * time index, never the whole history.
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
  return db
    .all<{ id: number; addedAt: number; at: number; imported: number }>(
      sql`SELECT t.id AS "id", t.added_at AS "addedAt", p.started_at AS "at",
        p.imported_from IS NOT NULL AS "imported"
      FROM play_events AS p
      JOIN tracks AS t ON t.id = ${songFileSql(sql`p.song_id`)}
      WHERE p.counted = 1 AND (${inside})`,
    )
    .map((row) => ({ ...row, imported: row.imported === 1 }));
};

/** When the oldest counted play started (Throwbacks' last step), or null with none. */
export const oldestCountedPlayAt = (db: LibraryDatabase): number | null =>
  db.get<{ at: number } | undefined>(
    sql`SELECT started_at AS "at" FROM play_events WHERE counted = 1 ORDER BY started_at LIMIT 1`,
  )?.at ?? null;
