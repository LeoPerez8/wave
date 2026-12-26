/** What a song's stats page reads of its plays (#2907), from this device alone. */
import { songStatsYear, type SongPlay, type SongStatsInput } from "@wave/core";
import { sql } from "drizzle-orm";

import { songIdsOf, type DetailedSong } from "../songDetails.ts";
import type { LibraryDatabase } from "./database.ts";
import { decodedRows } from "./offThreadReads.ts";
import { songPlaysIn } from "./stats.ts";
import { endedSql } from "./statsSongs.ts";

/** A play as it is read, its answers SQLite's 0 or 1. */
const songPlay = (row: { readonly [K in keyof SongPlay]: number }): SongPlay => ({
  startedAt: row.startedAt,
  counted: row.counted === 1,
  ended: row.ended === 1,
  finished: row.finished === 1,
});

/**
 * [detailed]'s plays up to [now], its file's and its streams' together (Core's `songStats`): the
 * total as Song Details counts it, on whatever album (Stats' rankings keep a stream heard on another
 * album apart), its place this year by the rankings' rule (most plays,
 * then time, then the latest), and Wave's own plays one by one. A play still going on hasn't
 * ended, whatever is on record for it, and neither has one started again (`endedSql`).
 */
export const songStatsInput = (
  db: LibraryDatabase,
  detailed: DetailedSong,
  now: number,
): SongStatsInput => {
  const ids = sql`SELECT value FROM json_each(${JSON.stringify(songIdsOf(db, detailed))})`;
  const { plays, listenedMs } = db.get<{ plays: number; listenedMs: number }>(
    sql`SELECT coalesce(sum(plays), 0) AS "plays", coalesce(sum(listened), 0) AS "listenedMs"
      FROM (${songPlaysIn({ from: null, to: now }, ids)})`,
  )!;
  const { plays: yearPlays, above } = db.get<{ plays: number | null; above: number }>(
    sql`WITH year AS MATERIALIZED (${songPlaysIn(songStatsYear(now))}),
      own AS (SELECT sum(plays) AS plays, sum(listened) AS listened, max(latest) AS latest
        FROM year WHERE song_id IN (${ids}))
      SELECT own.plays AS "plays", (SELECT count(*) FROM year WHERE song_id NOT IN (${ids})
        AND (year.plays, year.listened, year.latest) > (own.plays, own.listened, own.latest)) AS "above"
      FROM own`,
  )!;
  return {
    plays,
    listenedMs,
    yearPlace: yearPlays === null ? null : above + 1,
    own: decodedRows(
      db,
      sql`SELECT started_at AS "startedAt", counted AS "counted",
          ${endedSql} AS "ended",
          NOT ongoing AND end_reason = 'completed' AS "finished"
        FROM play_events
        WHERE song_id IN (${ids}) AND imported_from IS NULL AND NOT removed AND started_at <= ${now}
        ORDER BY started_at`,
      songPlay,
    ),
    now,
  };
};
