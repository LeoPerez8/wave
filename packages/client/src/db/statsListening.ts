import {
  listeningSpans,
  statsWindow,
  type StatsListeningInput,
  type StatsPeriod,
} from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { songPlaysIn } from "./stats.ts";

/** Wave's own counted plays, those Listening History lists, by its index. */
export const OWN_PLAYS = sql`play_events INDEXED BY play_events_history_idx
  WHERE counted = 1 AND imported_from IS NULL AND NOT removed`;

/**
 * What Stats' total and chart show for [period] (Core's `statsListening`): the period's counted
 * plays and their time as the rankings count them, imported ones included, and what was heard
 * with Wave in each of the chart's spans, with the play Listening History opens at.
 */
export const statsListeningInput = (
  db: LibraryDatabase,
  period: StatsPeriod,
  now: number,
): StatsListeningInput => {
  const total = db.all<{ plays: number; listenedMs: number }>(sql`
    SELECT coalesce(sum(plays), 0) AS "plays", coalesce(sum(listened), 0) AS "listenedMs"
    FROM (${songPlaysIn(statsWindow(period, now))})`)[0]!;
  const oldest =
    period === "all"
      ? (db.all<{ at: number }>(
          sql`SELECT started_at AS "at" FROM ${OWN_PLAYS} ORDER BY started_at ASC, id ASC LIMIT 1`,
        )[0]?.at ?? null)
      : null;
  const spans = listeningSpans(period, now, oldest);
  if (spans.length === 0) return { period, ...total, spans: [] };
  const heard = new Map(
    db
      .all<{ start: number; listenedMs: number | null; latestPlayId: number | null }>(
        sql`SELECT value ->> 'start' AS "start",
          (SELECT sum(listened_ms) FROM ${OWN_PLAYS}
            AND started_at >= value ->> 'start' AND started_at < value ->> 'end') AS "listenedMs",
          (SELECT id FROM ${OWN_PLAYS}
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
