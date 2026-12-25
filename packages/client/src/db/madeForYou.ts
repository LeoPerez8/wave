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
  isLosslessFile,
  releaseShownDate,
  smartPlayWindows,
  type MadeForYouListening,
  type ReleaseKeySong,
  type SmartSong,
  type ThrowbackPlay,
} from "@wave/core";
import { sql, type SQL } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { smartSongTags, withSmartSongTags } from "./smartRuleValues.ts";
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

interface ListeningRow {
  id: number;
  addedAt: number;
  recordingKey: string | null;
  lastCountedAt: number | null;
  countedBeforeToday: number;
  starredAt: number | null;
  durationMs: number;
}

/** A light row as Core reads it: whether it was counted before today as a boolean. */
type Listened = Omit<ListeningRow, "countedBeforeToday"> & { countedBeforeToday: boolean };

/**
 * Each Library song's light row, [where] narrowing them; [more] adds columns, [joins] the tables
 * they read (`smartPlaylistFacts`).
 */
const listeningRows = <R extends object = Record<never, never>>(
  db: LibraryDatabase,
  today: number,
  where: SQL,
  more: SQL = sql``,
  joins: SQL = sql``,
): (Listened & R)[] =>
  db
    .all<ListeningRow & R>(
      sql`SELECT t.id AS "id", t.added_at AS "addedAt", t.recording_key AS "recordingKey",
        c.last_counted_at AS "lastCountedAt",
        (c.last_counted_at IS NOT NULL AND (c.last_counted_at < ${today} OR EXISTS (
          SELECT 1 FROM play_events AS p WHERE p.song_id = f.song_id AND p.started_at < ${today}
            AND p.counted = 1 AND NOT p.removed))) AS "countedBeforeToday",
        s.added_at AS "starredAt", t.duration_ms AS "durationMs"${more}
      FROM tracks AS t
      LEFT JOIN song_files AS f ON f.track_id = t.id
      LEFT JOIN song_totals AS c ON c.song_id = f.song_id AND c.counted_plays > 0
      LEFT JOIN song_stars AS s ON s.song_id = f.song_id AND s.deleted = 0
      ${joins}
      ${where}`,
    )
    .map(
      (row) =>
        ({
          ...(row as ListeningRow),
          countedBeforeToday: row.countedBeforeToday === 1,
        }) as Listened & R,
    );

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

/** What the owner's rules read besides the listening: the song's date, its file, its plays. */
interface FactsRow {
  releaseDate: string | null;
  year: number | null;
  fileName: string | null;
  bitrateKbps: number | null;
  allTime: number;
  days30: number;
  days90: number;
  thisYear: number;
}

/** A song's names, which a date the owner typed is kept by (Core's `typedReleaseKey`). */
type NamesRow = ReleaseKeySong & { readonly album: string };

/**
 * Every Library song's listening (missing songs too) as `madeForYouListening`
 * reads it, with its length: what a smart playlist with the owner's rules
 * (Core's `SmartSong`) picks from, and the editor counts, its genre, album and
 * artists' keys aside (`smartSongTags`, which only songs change, read apart;
 * `withSmartSongTags` joins them). With it, what Release date, File quality
 * and Plays read: the date Wave shows (the original-date tag, where a date
 * typed or found on this phone is kept too, else the Year; Core's
 * `releaseShownDate`), its file here (lossless by Core's `isLosslessFile`, its
 * bitrate; null for a missing song), and its counted plays as Stats counts
 * them, in all (`song_totals`) and since each of Core's `smartPlayWindows`
 * started (over the plays' time index). With [names], its title, artist and
 * album too, for the dates typed on another phone (Core's
 * `smartSongsWithTypedDates`). One statement, read once, then filtered in
 * Core.
 */
export function smartPlaylistFacts(db: LibraryDatabase, today: number): SmartSong[];
export function smartPlaylistFacts(
  db: LibraryDatabase,
  today: number,
  names: boolean,
): (SmartSong & Partial<NamesRow>)[];
export function smartPlaylistFacts(
  db: LibraryDatabase,
  today: number,
  names = false,
): (SmartSong & Partial<NamesRow>)[] {
  const windows = smartPlayWindows(today);
  const since = Math.min(windows.days30, windows.days90, windows.thisYear);
  const rows = listeningRows<FactsRow & Partial<NamesRow>>(
    db,
    today,
    sql``,
    sql`, t.release_date AS "releaseDate", t.year AS "year",
      CASE WHEN t.path IS NULL THEN NULL ELSE t.file_name END AS "fileName",
      t.bitrate_kbps AS "bitrateKbps", coalesce(c.counted_plays, 0) AS "allTime",
      coalesce(w.days30, 0) AS "days30", coalesce(w.days90, 0) AS "days90",
      coalesce(w.thisYear, 0) AS "thisYear"${
        names ? sql`, t.title AS "title", t.artist_credit AS "artist", al.title AS "album"` : sql``
      }`,
    sql`LEFT JOIN (
        SELECT song_id, sum(started_at >= ${windows.days30}) AS days30,
          sum(started_at >= ${windows.days90}) AS days90,
          sum(started_at >= ${windows.thisYear}) AS thisYear
        FROM play_events WHERE counted AND NOT removed AND song_id IS NOT NULL
          AND started_at >= ${since}
        GROUP BY song_id
      ) AS w ON w.song_id = f.song_id
      ${names ? sql`LEFT JOIN albums AS al ON al.id = t.album_id` : sql``}`,
  );
  return rows.map(
    ({ releaseDate, year, fileName, bitrateKbps, allTime, days30, days90, thisYear, ...row }) => ({
      ...row,
      released: releaseShownDate({ original: releaseDate, year }),
      file: fileName === null ? null : { lossless: isLosslessFile(fileName), bitrateKbps },
      playCounts: { allTime, days30, days90, thisYear },
    }),
  );
}

/**
 * Every Library song's light row with its genre, album and artists' keys
 * (`smartPlaylistFacts` and `smartSongTags` in one go), as the rules read it.
 */
export function smartPlaylistSongs(db: LibraryDatabase, today: number): SmartSong[];
export function smartPlaylistSongs(
  db: LibraryDatabase,
  today: number,
  names: boolean,
): (SmartSong & Partial<NamesRow>)[];
export function smartPlaylistSongs(
  db: LibraryDatabase,
  today: number,
  names = false,
): (SmartSong & Partial<NamesRow>)[] {
  return withSmartSongTags(smartPlaylistFacts(db, today, names), smartSongTags(db));
}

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
