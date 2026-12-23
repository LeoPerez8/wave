/** Phone-local Deezer answers, including permanent misses, keyed by video id. */
import { and, eq, gt, isNotNull, isNull, asc, sql } from "drizzle-orm";
import type { RecapSongGenre, StreamGenres } from "@wave/core";
import type { LibraryDatabase } from "./database.ts";
import { confirmedStreamGenres, streamGenreHints } from "./genreClassifications.ts";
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
        eq(playEvents.removed, false),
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
 * The genres of the streams [videoIds] by video id: a confirmed genre classification
 * (`confirmedStreamGenres`), which takes precedence, else the phone's older Deezer answer. A
 * provisional classification is never read.
 */
export const streamedSongGenres = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): RecapSongGenre[] => {
  if (videoIds.length === 0) return [];
  const confirmed = confirmedStreamGenres(db, videoIds);
  // One statement however many songs: a replayed read runs this in every pass (#1452).
  const rows = db
    .all<RecapSongGenre>(
      sql`SELECT video_id AS id, genre FROM streamed_genres
        WHERE video_id IN (SELECT value FROM json_each(${JSON.stringify(videoIds)}))`,
    )
    .filter((row) => !confirmed.has(String(row.id)));
  for (const [id, genres] of confirmed)
    rows.push({ id, genre: genres[0] ?? null, genres: genres.length > 1 ? genres : null });
  return rows;
};

/**
 * What Magic Queue knows of the streams [videoIds]' genres, by video id (Core's `StreamGenres`):
 * their own (`streamedSongGenres`), else a provisional classification's hints. A stream with
 * neither is left out.
 */
export const streamGenres = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): Map<string, StreamGenres> => {
  const known = new Map<string, StreamGenres>();
  if (videoIds.length === 0) return known;
  for (const row of streamedSongGenres(db, videoIds)) {
    const genres = row.genres?.length ? row.genres : row.genre === null ? [] : [row.genre];
    if (genres.length > 0) known.set(String(row.id), { genres, genreHints: null });
  }
  for (const [videoId, hints] of streamGenreHints(db, videoIds))
    if (!known.has(videoId)) known.set(videoId, { genres: null, genreHints: hints });
  return known;
};
