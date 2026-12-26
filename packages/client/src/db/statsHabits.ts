/**
 * What Stats' Habits page reads (Core's `statsHabits`). Kept free of Expo so the store tests run
 * it against a real SQLite (`testDatabase.ts`).
 */
import { habitsFrom, type HabitArtist, type HabitPlay, type HabitsInput } from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { decodedValues } from "./offThreadReads.ts";
import { songFileSql } from "./songs.ts";

const playRow = (row: readonly unknown[]): HabitPlay => ({
  id: row[0] as number,
  startedAt: row[1] as number,
  listenedMs: row[2] as number,
  songId: row[3] as number | null,
});

const artistRow = (row: readonly unknown[]): HabitArtist => ({
  songId: row[0] as number,
  key: row[1] as string,
  name: row[2] as string,
});

/**
 * This calendar year's plays up to [now], oldest first: Wave's own counted ones, those Listening
 * History lists, by its index. Each song comes with the artists of its own credit: its file's,
 * else those it keeps.
 */
export const statsHabitsInput = (db: LibraryDatabase, now: number): HabitsInput => {
  const own = sql`FROM play_events INDEXED BY play_events_history_idx
    WHERE counted = 1 AND imported_from IS NULL AND NOT removed
      AND started_at BETWEEN ${habitsFrom(now)} AND ${now}`;
  return {
    now,
    plays: decodedValues(
      db,
      sql`SELECT id, started_at, listened_ms, song_id ${own} ORDER BY started_at, id`,
      playRow,
    ),
    artists: decodedValues(
      db,
      sql`WITH heard AS (SELECT DISTINCT song_id ${own} AND song_id IS NOT NULL),
          shown AS (SELECT song_id, ${songFileSql(sql`heard.song_id`)} AS track_id FROM heard)
        SELECT shown.song_id, a.key, a.name
          FROM shown JOIN track_artists AS ta ON ta.track_id = shown.track_id
          JOIN artists AS a ON a.id = ta.artist_id
        UNION ALL
        SELECT shown.song_id, c.artist_key, coalesce(a.name, c.name)
          FROM shown JOIN song_artists AS c ON c.song_id = shown.song_id
          LEFT JOIN artists AS a ON a.key = c.artist_key
          WHERE shown.track_id IS NULL`,
      artistRow,
    ),
  };
};
