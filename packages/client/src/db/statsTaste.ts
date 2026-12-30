/**
 * What Stats' Taste and Library page reads (every song heard, with what says when it came out, how
 * much of the Library was heard and what was heard on each device), and the Genres page's months.
 */
import {
  countedGenreSongIds,
  listeningSpans,
  sortKey,
  type DevicePlays,
  type GenreMonthPlays,
  type LibraryHeard,
  type ListeningSpan,
  type PlayedRelease,
  type RecapSongGenre,
  type StatsWindow,
} from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { decodedValues } from "./offThreadReads.ts";
import { shownSongs, songFileSql } from "./songs.ts";
import { songGenres, songPlaysIn } from "./stats.ts";

const playedRelease = (row: readonly unknown[]): PlayedRelease => ({
  id: row[0] as number,
  countedPlays: row[1] as number,
  listenedMs: row[2] as number,
  latestPlayAt: row[3] as number,
  inLibrary: row[4] === 1,
  title: row[5] as string,
  artist: row[6] as string,
  album: row[7] as string | null,
  original: row[8] as string | null,
  year: row[9] as number | null,
  sortKey: (row[10] as string | null) ?? sortKey(row[5] as string),
});

/**
 * Each song's counted plays within [window], by song id and in no order, as the rankings count
 * them, with its names and dates: its file's while it has one, else those the song keeps.
 */
export const playedReleases = (db: LibraryDatabase, window: StatsWindow): PlayedRelease[] =>
  decodedValues(
    db,
    sql`WITH plays AS (${songPlaysIn(window)}),
        shown AS (SELECT plays.*, ${songFileSql(sql`plays.song_id`)} AS track_id FROM plays)
      SELECT shown.song_id, shown.plays, shown.listened, shown.latest, t.id IS NOT NULL,
        coalesce(t.title, s.title), coalesce(t.artist_credit, s.artist),
        CASE WHEN t.id IS NULL THEN s.album ELSE a.title END,
        t.release_date, t.year, t.title_sort
      FROM shown JOIN songs AS s ON s.id = shown.song_id
      LEFT JOIN tracks AS t ON t.id = shown.track_id
      LEFT JOIN albums AS a ON a.id = t.album_id`,
    playedRelease,
  );

/** What Core's `statsGenreMonths` is worked out from. */
export interface GenreMonthsHistory {
  readonly spans: readonly ListeningSpan[];
  readonly months: readonly GenreMonthPlays[];
  readonly genres: readonly RecapSongGenre[];
}

/** What Taste and Library shows besides the years: Core's `statsLibraryHeard` and `statsDevices`. */
export interface StatsTasteHistory {
  readonly library: LibraryHeard;
  readonly devices: readonly DevicePlays[];
}

/** Each song's counted plays of Wave's own in each of [spans]: an import's dates are made up. */
const monthPlays = (db: LibraryDatabase, spans: readonly ListeningSpan[]): GenreMonthPlays[] => {
  // Bound each JSON row even for imported or synced histories. A sentinel extra
  // play switches the entire read back to SQL grouping without dropping plays.
  const maxPlays = 8192;
  const packed = db.all<{ month: number; ids: string }>(sql`
    SELECT months.key AS month,
      (SELECT json_group_array(song_id) FROM (
        SELECT e.song_id FROM play_events AS e INDEXED BY play_events_history_idx
        WHERE e.counted = 1 AND e.imported_from IS NULL AND NOT e.removed AND e.song_id IS NOT NULL
          AND e.started_at >= months.value ->> 'start' AND e.started_at < months.value ->> 'end'
        LIMIT ${maxPlays + 1}
      )) AS ids
    FROM json_each(${JSON.stringify(spans)}) AS months ORDER BY months.key`);
  const rows: { month: number; songId: number; countedPlays: number }[] = [];
  for (const { month, ids } of packed) {
    const songs: number[] = JSON.parse(ids);
    if (songs.length > maxPlays || songs.some((id) => !Number.isSafeInteger(id))) {
      return resolveMonthSongs(
        db,
        db.all<{ month: number; songId: number; countedPlays: number }>(
          sql`SELECT months.key AS "month", e.song_id AS "songId", count(*) AS "countedPlays"
      FROM json_each(${JSON.stringify(spans)}) AS months
      CROSS JOIN play_events AS e INDEXED BY play_events_history_idx
      WHERE e.counted = 1 AND e.imported_from IS NULL AND NOT e.removed AND e.song_id IS NOT NULL
        AND e.started_at >= months.value ->> 'start' AND e.started_at < months.value ->> 'end'
      GROUP BY months.key, e.song_id`,
        ),
      );
    }
    const counts = new Map<number, number>();
    for (const id of songs) counts.set(id, (counts.get(id) ?? 0) + 1);
    for (const songId of [...counts.keys()].sort((a, b) => a - b))
      rows.push({ month, songId, countedPlays: counts.get(songId)! });
  }
  return resolveMonthSongs(db, rows);
};

const resolveMonthSongs = (
  db: LibraryDatabase,
  rows: readonly { month: number; songId: number; countedPlays: number }[],
): GenreMonthPlays[] => {
  const shown = shownSongs(db, [...new Set(rows.map(({ songId }) => songId))]);
  return rows.map(({ month, songId, countedPlays }) => {
    const song = shown.get(songId)!;
    return { month, countedPlays, id: song.kind === "library" ? song.id : song.videoId };
  });
};

/**
 * The last 12 months' plays up to [now] by month, with their songs' genres
 * ([includeStreamedGenres] as Stats' podium).
 */
export const genreMonthsHistory = (
  db: LibraryDatabase,
  now: number,
  includeStreamedGenres: boolean,
): GenreMonthsHistory => {
  const spans = listeningSpans("year", now, null);
  const months = monthPlays(db, spans);
  return {
    spans,
    months,
    genres: songGenres(db, [...new Set(countedGenreSongIds(months))], includeStreamedGenres),
  };
};

/** The Library file [t] was never heard, in any copy or stream of its song. */
const NEVER_HEARD = sql`NOT EXISTS (SELECT 1 FROM song_files AS f
  JOIN song_totals AS c ON c.song_id = f.song_id
  WHERE f.track_id = t.id AND c.counted_plays > 0)`;

const devicePlay = (row: readonly unknown[]): DevicePlays => ({
  device: row[0] as DevicePlays["device"],
  id: row[1] as number,
  countedPlays: row[2] as number,
  listenedMs: row[3] as number,
  latestPlayAt: row[4] as number,
  // Two songs alike in plays, time and latest play: the id decides.
  sortKey: "",
});

/**
 * The page's other reads up to [now]: the Library's songs with a file and how many were heard, and
 * every song's counted plays by device, imported ones as the phone's.
 */
export const statsTasteHistory = (db: LibraryDatabase, now: number): StatsTasteHistory => {
  return {
    library: db.all<LibraryHeard>(
      sql`SELECT count(*) AS "songs", count(*) - count(*) FILTER (WHERE ${NEVER_HEARD}) AS "heard"
        FROM tracks AS t WHERE t.path IS NOT NULL`,
    )[0]!,
    devices: decodedValues(
      db,
      sql`SELECT source, song_id, count(*), sum(listened_ms), max(started_at) FROM play_events
        WHERE counted AND NOT removed AND song_id IS NOT NULL AND started_at <= ${now}
        GROUP BY source, song_id`,
      devicePlay,
    ),
  };
};

/** The Library's songs with a file that were never heard, by title. */
export const neverPlayedSongs = (db: LibraryDatabase): number[] =>
  db
    .all<{ id: number }>(
      sql`SELECT t.id AS "id" FROM tracks AS t WHERE t.path IS NOT NULL AND ${NEVER_HEARD}
        ORDER BY t.title_sort, t.id`,
    )
    .map(({ id }) => id);
