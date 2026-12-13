/** Phone-local Deezer answers, including permanent misses, keyed by video id. */
import { and, eq, gt, isNotNull, isNull, asc, sql } from "drizzle-orm";
import type { RecapSongGenre } from "@wave/core";
import type { LibraryDatabase } from "./database.ts";
import { confirmedStreamGenres } from "./genreClassifications.ts";
import { playEvents, streamedGenres } from "./schema.ts";

/** Bounded keyset page of videos in history that have never received an answer. */
export const pendingStreamedGenres = (db: LibraryDatabase, after: string, limit = 32): string[] =>
  db
    .selectDistinct({ videoId: playEvents.videoId })
    .from(playEvents)
    .leftJoin(streamedGenres, eq(streamedGenres.videoId, playEvents.videoId))
    .where(
      and(
        isNotNull(playEvents.videoId),
        eq(playEvents.counted, true),
        isNull(streamedGenres.videoId),
        gt(playEvents.videoId, after),
      ),
    )
    .orderBy(asc(playEvents.videoId))
    .limit(limit)
    .all()
    .map((row) => row.videoId!);

export const keepStreamedGenre = (
  db: LibraryDatabase,
  videoId: string,
  genre: string | null,
): void => {
  db.insert(streamedGenres).values({ videoId, genre }).onConflictDoNothing().run();
};

/**
 * The genres of the streams [videoIds] by video id: the phone's Deezer answer, else a confirmed
 * genre classification (`confirmedStreamGenres`). A provisional classification is never read.
 */
export const streamedSongGenres = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): RecapSongGenre[] => {
  if (videoIds.length === 0) return [];
  // One statement however many songs: a replayed read runs this in every pass (#1452).
  const answered = db.all<RecapSongGenre>(
    sql`SELECT video_id AS id, genre FROM streamed_genres
      WHERE video_id IN (SELECT value FROM json_each(${JSON.stringify(videoIds)}))`,
  );
  const known = new Set(answered.flatMap((row) => (row.genre === null ? [] : [row.id])));
  const confirmed = confirmedStreamGenres(
    db,
    videoIds.filter((id) => !known.has(id)),
  );
  if (confirmed.size === 0) return answered;
  const rows = answered.filter((row) => !confirmed.has(String(row.id)));
  for (const [id, genres] of confirmed)
    rows.push({ id, genre: genres[0] ?? null, genres: genres.length > 1 ? genres : null });
  return rows;
};
