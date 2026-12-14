/** Phone-local ReccoBeats feature cache for songs in the candidate catalog. */
import { and, asc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import {
  djMoodFeaturesSteps,
  finishSteps,
  soundFields,
  type SoundProfile,
  type SoundField,
  type DjAudioFeatures,
  type DjMoodFeatureRow,
} from "@wave/core";

import type { LibraryDatabase } from "./database.ts";
import { candidateSongs, djMoodFeatures } from "./schema.ts";
import { readPlaylistYtSong } from "@wave/core";
import { chunks } from "./chunks.ts";

export const DJ_MOOD_MISS_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const DJ_MOOD_PAGE_SIZE = 40;
/**
 * How long a song whose lookup failed (a service error, an answer that doesn't
 * read) waits before it is due again (#1437). Unsaved, it stayed due, and every
 * pass the catalog started read and asked about it again.
 */
export const DJ_MOOD_RETRY_MS = 6 * 60 * 60 * 1000;
/**
 * How many lookups of a song may fail in a row before it is left (#1449): the last failure is
 * kept as a miss, due again only when misses expire (`DJ_MOOD_MISS_TTL_MS`). A 6-hour wait that
 * came round forever kept asking about a song no service could answer for.
 */
export const DJ_MOOD_MAX_FAILURES = 3;

export interface DjMoodLookupSong {
  readonly videoId: string;
  readonly title: string;
  readonly artists: readonly string[];
  readonly durationMs: number | null;
}

/** One page of candidate songs due for a mood lookup. */
export interface DjMoodLookupPage {
  /** The songs whose stored entry reads, in video-id order. */
  readonly songs: DjMoodLookupSong[];
  /** Video ids whose stored entry no longer reads; the worker saves them as misses. */
  readonly unreadable: string[];
  /** The page's last video id, read or not, as the next page's cursor; null when it is empty. */
  readonly last: string | null;
}

/** Candidate songs with no answer, or an expired miss, in video-id order. */
export const pendingDjMoodSongs = (
  db: LibraryDatabase,
  after: string,
  now: number,
  limit = DJ_MOOD_PAGE_SIZE,
  requested?: readonly string[],
): DjMoodLookupPage => {
  const rows = db
    .select({ videoId: candidateSongs.videoId, song: candidateSongs.song })
    .from(candidateSongs)
    .leftJoin(djMoodFeatures, eq(djMoodFeatures.videoId, candidateSongs.videoId))
    .where(
      and(
        gt(candidateSongs.videoId, after),
        requested
          ? sql`${candidateSongs.videoId} IN (SELECT value FROM json_each(${JSON.stringify(requested)}))`
          : undefined,
        // A compatible tagged copy belongs to the ISRC worker, including during backoff.
        sql`${candidateSongs.videoId} NOT IN (SELECT video_id FROM sound_video_copies WHERE isrc IS NOT NULL)`,
        or(
          isNull(djMoodFeatures.videoId),
          and(
            or(
              isNull(djMoodFeatures.energy),
              isNull(djMoodFeatures.valence),
              isNull(djMoodFeatures.acousticness),
              isNull(djMoodFeatures.mode),
            ),
            lte(djMoodFeatures.checkedAt, now - DJ_MOOD_MISS_TTL_MS),
          ),
        ),
      ),
    )
    .orderBy(asc(candidateSongs.videoId))
    .limit(limit)
    .all();
  const songs: DjMoodLookupSong[] = [];
  const unreadable: string[] = [];
  for (const { videoId, song } of rows) {
    const parsed = readPlaylistYtSong(song);
    if (parsed === null) unreadable.push(videoId);
    else
      songs.push({
        videoId,
        title: parsed.title,
        artists: parsed.artists,
        durationMs: parsed.durationMs,
      });
  }
  return { songs, unreadable, last: rows.at(-1)?.videoId ?? null };
};

export interface DjMoodFeatureWrite {
  readonly videoId: string;
  readonly isrc: string | null;
  readonly features: SoundProfile | null;
  readonly checkedAt: number;
  /**
   * The lookup failed rather than missed: the song is due again after `DJ_MOOD_RETRY_MS`, or,
   * at its `DJ_MOOD_MAX_FAILURES`th failure in a row, after `DJ_MOOD_MISS_TTL_MS` like a miss.
   */
  readonly failed?: boolean;
}

/**
 * Saves misses with their check time (a failed lookup as one due again after
 * `DJ_MOOD_RETRY_MS`, until `DJ_MOOD_MAX_FAILURES` in a row leave it as a plain
 * miss); a found feature row is kept forever. A song the catalog pruned since its
 * page was read is skipped, in the same transaction as the writes.
 */
export const keepDjMoodFeatures = (
  db: LibraryDatabase,
  writes: readonly DjMoodFeatureWrite[],
): void => {
  if (writes.length === 0) return;
  db.transaction((tx) => {
    const present = new Set<string>();
    for (const ids of chunks(writes.map(({ videoId }) => videoId)))
      for (const { videoId } of tx
        .select({ videoId: candidateSongs.videoId })
        .from(candidateSongs)
        .where(inArray(candidateSongs.videoId, ids))
        .all())
        present.add(videoId);
    for (const write of writes) {
      if (!present.has(write.videoId)) continue;
      const known = tx
        .select()
        .from(djMoodFeatures)
        .where(eq(djMoodFeatures.videoId, write.videoId))
        .get();
      if (
        known?.energy != null &&
        known.valence != null &&
        known.acousticness != null &&
        known.mode != null
      )
        continue;
      const evidence: Partial<
        Record<
          SoundField,
          { value: number; at: number; source: string; confidence: string; version: number }
        >
      > = JSON.parse(known?.evidence ?? "{}");
      const conflict = known?.isrc && write.isrc && known.isrc !== write.isrc;
      for (const field of soundFields) {
        const value = write.features?.[field];
        if (!conflict && value !== undefined && !evidence[field])
          evidence[field] = {
            value,
            at: write.checkedAt,
            source: "reccobeats",
            confidence: "metadata",
            version: 1,
          };
      }
      const failures = write.failed ? (known?.failures ?? 0) + 1 : 0;
      const retried = write.failed && failures < DJ_MOOD_MAX_FAILURES;
      const values = {
        isrc: known?.isrc ?? write.isrc,
        evidence: JSON.stringify(evidence),
        energy: evidence.energy?.value ?? null,
        valence: evidence.valence?.value ?? null,
        acousticness: evidence.acousticness?.value ?? null,
        mode: evidence.mode?.value ?? null,
        // A failed lookup is kept as a miss that expires after the retry wait, not the miss TTL.
        checkedAt: retried
          ? write.checkedAt - DJ_MOOD_MISS_TTL_MS + DJ_MOOD_RETRY_MS
          : write.checkedAt,
        failures,
      };
      tx.insert(djMoodFeatures)
        .values({ videoId: write.videoId, ...values })
        .onConflictDoUpdate({ target: djMoodFeatures.videoId, set: values })
        .run();
    }
  });
};

/**
 * The kept feature rows of the requested videos, misses included, by video id (Core's
 * `djMoodFeaturesSteps` reads them). One statement whatever the count: a replayed read runs
 * again from the top after each statement, so a statement per 500 ids made thousands of
 * videos cost a pass each, the last ones holding the JS thread longest (#1532).
 */
export const djMoodFeatureRows = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): DjMoodFeatureRow[] =>
  videoIds.length === 0
    ? []
    : db.all<DjMoodFeatureRow>(sql`SELECT video_id AS id, energy, valence, acousticness, mode
        FROM (SELECT video_id,energy,valence,acousticness,mode FROM dj_mood_features
          UNION ALL SELECT * FROM stream_library_sound)
        WHERE video_id IN (SELECT value FROM json_each(${JSON.stringify(videoIds)}))
          AND (energy IS NOT NULL OR valence IS NOT NULL OR acousticness IS NOT NULL)`);

/**
 * The kept feature rows of every candidate catalog song, misses left out: what
 * `djMoodFeatureRows` gives for every catalog video id, joined in SQLite instead
 * of passing thousands of ids in (#1584).
 */
export const djCatalogMoodFeatureRows = (db: LibraryDatabase): DjMoodFeatureRow[] =>
  db.all<DjMoodFeatureRow>(sql`SELECT f.video_id AS id, f.energy, f.valence, f.acousticness, f.mode
    FROM dj_mood_features AS f
    JOIN candidate_songs AS c ON c.video_id = f.video_id
    WHERE f.energy IS NOT NULL OR f.valence IS NOT NULL OR f.acousticness IS NOT NULL
    UNION ALL SELECT * FROM stream_library_sound`);

/** Cached feature rows for the requested videos; misses are omitted. */
export const selectDjMoodFeatures = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): ReadonlyMap<string, DjAudioFeatures> =>
  finishSteps(djMoodFeaturesSteps(djMoodFeatureRows(db, videoIds)));
