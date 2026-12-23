/**
 * Each song's all-time listening (`song_totals`, #2471), which SQLite keeps as plays are
 * written, linked or merged (the triggers of migration `0086_songs`), so Home's all-time
 * summaries read a row per played song, or a few of them, rather than every play. Kept free of
 * Expo so the store tests run it against a real SQLite (`testDatabase.ts`).
 */
import { parseTrackId, type ListeningSums } from "@wave/core";
import { sql } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import { SONG_TOTALS } from "./songsMigration.ts";

/** `song_totals`' columns, in the order `SONG_TOTALS` gives them. */
const COLUMNS = sql`song_id, plays, counted_plays, listened_ms, counted_listened_ms,
  last_played_at, last_counted_at`;

/**
 * The songs whose kept totals differ from their history, by id: none, unless something wrote
 * `song_totals` or `play_events` past the triggers. Reads the whole history; for checks, not for
 * screens.
 */
export const songTotalsDrift = (db: LibraryDatabase): number[] =>
  db
    .all<{ songId: number }>(
      sql`WITH history AS (${sql.raw(SONG_TOTALS)}), kept AS (SELECT ${COLUMNS} FROM song_totals)
        SELECT song_id AS "songId" FROM (SELECT * FROM kept EXCEPT SELECT * FROM history)
        UNION SELECT song_id FROM (SELECT * FROM history EXCEPT SELECT * FROM kept)
        ORDER BY 1`,
    )
    .map((row) => row.songId);

/** Sums every song's totals again from the history, as migration `0086_songs` first did. */
export const rebuildSongTotals = (db: LibraryDatabase): void => {
  db.transaction((tx) => {
    tx.run(sql`DELETE FROM song_totals`);
    tx.run(sql`INSERT INTO song_totals (${COLUMNS}) ${sql.raw(SONG_TOTALS)}`);
  });
};

/**
 * The whole history's listening, summed in one row (Core's `summedListeningTotals` reads it):
 * time listened over every play, counted plays, songs with a counted play, the latest play. A
 * song listened is one with a file or a video it streams as (`song_aliases`), however many of
 * either; a song gone from the Library keeps its time and plays.
 */
export const listeningSums = (db: LibraryDatabase): ListeningSums =>
  db.get<ListeningSums>(sql`
    SELECT coalesce(sum(listened_ms), 0) AS "listenedMs",
      coalesce(sum(counted_plays), 0) AS "countedPlays",
      coalesce(sum(counted_plays > 0 AND (
        EXISTS (SELECT 1 FROM song_files AS f JOIN tracks ON tracks.id = f.track_id
          WHERE f.song_id = song_totals.song_id)
        OR EXISTS (SELECT 1 FROM song_aliases AS a WHERE a.song_id = song_totals.song_id
          AND a.alias >= 'v:' AND a.alias < 'v;'))), 0) AS "songsListened",
      max(last_played_at) AS "lastPlayedAt"
    FROM song_totals`)!;

/**
 * Each of the songs [trackIds]' counted plays over all time, by queue track id (a Library
 * song's id, or `yt:` and a streamed song's video id); those never counted are left out. A
 * queued file or video counts its song's plays, every one (#2468): a file and its stream are
 * one song. What Smart Shuffle and a Magic Queue's seeds weigh songs by. Reads the kept totals:
 * a row per song, never the play history.
 */
export const songCountedPlays = (
  db: LibraryDatabase,
  trackIds: readonly string[],
): Map<string, number> => {
  const aliases = new Map<string, string>();
  for (const id of trackIds) {
    const ref = parseTrackId(id);
    if (ref?.kind === "library") aliases.set(id, `t:${ref.id}`);
    else if (ref?.kind === "yt") aliases.set(id, `v:${ref.videoId}`);
  }
  if (aliases.size === 0) return new Map();
  // A file's song by its file (`song_files`, which a song keeps), a video's by its alias.
  const counted = new Map(
    chunks([...new Set(aliases.values())]).flatMap((some) =>
      db
        .all<{ alias: string; countedPlays: number }>(
          sql`WITH wanted AS (SELECT value AS alias FROM json_each(${JSON.stringify(some)}))
          SELECT wanted.alias AS "alias", max(t.counted_plays) AS "countedPlays" FROM wanted
          JOIN (
            SELECT 't:' || f.track_id AS alias, f.song_id FROM song_files AS f
              WHERE f.track_id IN (SELECT CAST(substr(alias, 3) AS integer) FROM wanted
                WHERE alias LIKE 't:%')
            UNION ALL
            SELECT a.alias, a.song_id FROM song_aliases AS a
              WHERE a.alias IN (SELECT alias FROM wanted WHERE alias LIKE 'v:%')
          ) AS songs ON songs.alias = wanted.alias
          JOIN song_totals AS t ON t.song_id = songs.song_id
          GROUP BY wanted.alias`,
        )
        .map((row) => [row.alias, row.countedPlays] as const),
    ),
  );
  const plays = new Map<string, number>();
  for (const [id, alias] of aliases) {
    const count = counted.get(alias) ?? 0;
    if (count > 0) plays.set(id, count);
  }
  return plays;
};

/**
 * Each of the Library songs [ids]' counted plays (their songs', #2468), by track id; those never
 * counted are left out. What Discover's mixes draw their seeds by.
 */
export const selectCountedPlays = (
  db: LibraryDatabase,
  ids: readonly number[],
): Map<number, number> =>
  // One statement however many ids (a cold mix build asks for the whole Library's, #1351).
  new Map(
    ids.length === 0
      ? []
      : db
          .all<{ id: number; plays: number }>(
            sql`SELECT f.track_id AS "id", t.counted_plays AS "plays" FROM song_files AS f
            JOIN song_totals AS t ON t.song_id = f.song_id
            WHERE f.track_id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))
              AND t.counted_plays > 0
            ORDER BY f.track_id`,
          )
          .map(({ id, plays }) => [id, plays] as const),
  );
