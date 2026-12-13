/**
 * YouTube play counts as the library database keeps them
 * (`schema.ytPlayCounts`, #2113): the latest count each video was seen with,
 * written in one statement per batch, read for the videos asked about only.
 * Which count stays and what leaves are Core's (`newerPlayCount`,
 * `PLAY_COUNT_UNSEEN_MS`, `PLAY_COUNTS_MOST`), in SQL. Kept free of Expo for
 * the store tests.
 */
import { PLAY_COUNTS_MOST, PLAY_COUNT_UNSEEN_MS, type YtPlayCount } from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";

/**
 * Writes [counts] over what was kept: a count replaces a video's kept one
 * unless that was seen later (Core's `newerPlayCount`). With [pruneAt] (the
 * caller's `catalogPruneDue`), then takes out what leaves at that time
 * (`prunePlayCounts`), in the same transaction.
 */
export const addPlayCounts = (
  db: LibraryDatabase,
  counts: readonly YtPlayCount[],
  { pruneAt }: { readonly pruneAt?: number } = {},
): void => {
  if (counts.length === 0) return;
  const rows = JSON.stringify(counts.map(({ videoId, views, seenAt }) => [videoId, views, seenAt]));
  db.transaction((tx) => {
    // `WHERE true` tells SQLite the upsert's ON CONFLICT isn't a join's ON.
    tx.run(
      sql`INSERT INTO yt_play_counts (video_id, views, seen_at)
        SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]')
        FROM json_each(${rows}) WHERE true
        ON CONFLICT (video_id) DO UPDATE SET views = excluded.views, seen_at = excluded.seen_at
        WHERE excluded.seen_at >= yt_play_counts.seen_at`,
    );
    if (pruneAt !== undefined) prunePlayCounts(tx, pruneAt);
  });
};

/** The kept counts of [videoIds], by video; one without a count is left out. */
export const selectPlayCounts = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): Map<string, YtPlayCount> => {
  const counts = new Map<string, YtPlayCount>();
  if (videoIds.length === 0) return counts;
  const rows = db.all<YtPlayCount>(
    sql`SELECT video_id AS videoId, views, seen_at AS seenAt FROM yt_play_counts
      WHERE video_id IN (SELECT value FROM json_each(${JSON.stringify(videoIds)}))`,
  );
  for (const row of rows) counts.set(row.videoId, row);
  return counts;
};

/**
 * Deletes what leaves at [now]: every count unseen for `PLAY_COUNT_UNSEEN_MS`,
 * then, past `PLAY_COUNTS_MOST`, the least recently seen (ties by video id).
 */
export const prunePlayCounts = (db: LibraryDatabase, now: number): void => {
  db.run(sql`DELETE FROM yt_play_counts WHERE seen_at <= ${now - PLAY_COUNT_UNSEEN_MS}`);
  const [held] = db.all<{ counts: number }>(sql`SELECT count(*) AS counts FROM yt_play_counts`);
  const over = (held?.counts ?? 0) - PLAY_COUNTS_MOST;
  if (over > 0)
    db.run(
      sql`DELETE FROM yt_play_counts WHERE video_id IN (
        SELECT video_id FROM yt_play_counts ORDER BY seen_at, video_id LIMIT ${over})`,
    );
};
