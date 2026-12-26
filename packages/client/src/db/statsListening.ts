import { listeningSpans, type StatsListeningInput, type StatsPeriod } from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { LISTED_PLAYS } from "./listeningHistory.ts";
import { songPlaysIn } from "./stats.ts";

/** When Wave's first own play ever began, of those Listening History lists; null without one. */
export const firstListedPlay = (db: LibraryDatabase): number | null =>
  db.all<{ at: number }>(
    sql`SELECT started_at AS "at" FROM ${LISTED_PLAYS} ORDER BY started_at ASC, id ASC LIMIT 1`,
  )[0]?.at ?? null;

/**
 * What Stats' total and chart show for [period] (Core's `statsListening`): the counted plays
 * and their time from the chart's first span on, imported ones included, and what was heard with
 * Wave in each span, with the play Listening History opens at. All time's total has no start: an
 * import can be older than Wave's first own play.
 */
export const statsListeningInput = (
  db: LibraryDatabase,
  period: StatsPeriod,
  now: number,
): StatsListeningInput => {
  const oldest = period === "all" ? firstListedPlay(db) : null;
  const spans = listeningSpans(period, now, oldest);
  const from = period === "all" ? null : spans[0]!.start;
  const total = db.all<{ plays: number; listenedMs: number }>(sql`
    SELECT coalesce(sum(plays), 0) AS "plays", coalesce(sum(listened), 0) AS "listenedMs"
    FROM (${songPlaysIn({ from, to: now })})`)[0]!;
  if (spans.length === 0) return { period, ...total, spans: [] };
  const heard = new Map(
    db
      .all<{ start: number; listenedMs: number | null; latestPlayId: number | null }>(
        sql`SELECT value ->> 'start' AS "start",
          (SELECT sum(listened_ms) FROM ${LISTED_PLAYS}
            AND started_at >= value ->> 'start' AND started_at < value ->> 'end') AS "listenedMs",
          (SELECT id FROM ${LISTED_PLAYS}
            AND started_at >= value ->> 'start' AND started_at < value ->> 'end'
            ORDER BY started_at DESC, id DESC LIMIT 1) AS "latestPlayId"
        FROM json_each(${JSON.stringify(spans)})`,
      )
      .map((row) => [row.start, row] as const),
  );
  return {
    period,
    ...total,
    spans: spans.map((span) => {
      const row = heard.get(span.start);
      return {
        ...span,
        listenedMs: row?.listenedMs ?? 0,
        latestPlayId: row?.latestPlayId ?? null,
      };
    }),
  };
};
