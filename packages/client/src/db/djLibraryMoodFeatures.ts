/** Device-local Library sound evidence. Only exact copies can borrow a file's trusted tag. */
import { sql } from "drizzle-orm";
import {
  djMoodFeaturesSteps,
  finishSteps,
  soundProfilesByIsrc,
  soundFields,
  type CatalogPageSong,
  type SoundField,
  type SoundProfile,
  type DjAudioFeatures,
  type TransitionSound,
  type DjMoodFeatureRow,
} from "@wave/core";
import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import { DJ_MOOD_MAX_FAILURES, DJ_MOOD_MISS_TTL_MS, DJ_MOOD_RETRY_MS } from "./djMoodFeatures.ts";

/** Playback can retain an exact, unambiguous tagged identity without becoming a radio sighting. */
export const rememberSoundStreams = (db: LibraryDatabase, songs: readonly CatalogPageSong[]) => {
  db.transaction((tx) => {
    for (const song of songs) {
      if (!song.videoId) continue;
      const credit = song.artists.join(", ");
      tx.run(sql`DELETE FROM sound_streams WHERE video_id=${song.videoId} AND
        (json_extract(recording,'$[1]') IS NOT ${song.title}
         OR json_extract(recording,'$[2]') IS NOT ${credit}
         OR json_extract(recording,'$[3]') IS NOT ${song.durationMs}
         OR EXISTS (SELECT 1 FROM tracks WHERE video_id=${song.videoId}))`);
      tx.run(sql`INSERT OR IGNORE INTO sound_streams(video_id,recording)
        SELECT video_id,json_array(min(isrc),title,artist_credit,duration_ms) FROM tracks
        WHERE video_id=${song.videoId} AND title=${song.title} AND artist_credit=${credit}
          AND duration_ms=${song.durationMs} AND duration_ms>0
        GROUP BY video_id HAVING count(DISTINCT isrc)=1`);
    }
  });
};

/** The Library songs of [ids] that lack sound, by the trusted recording views. */
const librarySoundGaps = (ids: readonly number[]) => sql`SELECT i.id AS id
  FROM library_sound_identity i LEFT JOIN sound_profiles p USING(recording)
  WHERE i.id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))
    AND i.path IS NOT NULL AND (i.code IS NOT NULL OR i.video_id <> '')
    AND NOT EXISTS(SELECT 1 FROM library_video_sound v WHERE v.id=i.id)
    AND (json_extract(p.evidence,'$.energy.value') IS NULL
      OR json_extract(p.evidence,'$.acousticness.value') IS NULL
      OR json_extract(p.evidence,'$.valence.value') IS NULL)`;

const completeSound = sql`energy IS NOT NULL AND valence IS NOT NULL AND acousticness IS NOT NULL`;

// Bound video ids can reach both sides of the union view through their indexes.
const videoSoundGaps = (
  db: LibraryDatabase,
  videos: readonly string[],
  playlists: readonly number[],
  firstOnly: boolean,
): string[] => {
  if (!videos.length && !playlists.length) return [];
  const pending = db.all<{ video: string }>(sql`WITH videos AS (
    SELECT value AS video FROM json_each(${JSON.stringify(videos)})
    UNION ALL SELECT CAST(json_extract(yt_song,'$.videoId') AS TEXT) FROM playlist_items
      WHERE playlist_id IN (SELECT value FROM json_each(${JSON.stringify(playlists)}))
        AND deleted=0 AND json_valid(yt_song)
  )
  SELECT DISTINCT video FROM videos WHERE video <> ''
    AND NOT EXISTS(SELECT 1 FROM dj_mood_features f WHERE f.video_id=video AND ${completeSound})
    ORDER BY video`);
  const missing: string[] = [];
  for (const batch of chunks(pending, 200)) {
    const bound = sql.join(
      batch.map(({ video }) => sql`${video}`),
      sql`, `,
    );
    const heard = new Set(
      db
        .all<{ video: string }>(
          sql`
      SELECT video_id AS video FROM stream_library_sound
      WHERE video_id IN (${bound}) AND ${completeSound}`,
        )
        .map((row) => row.video),
    );
    for (const { video } of batch) {
      if (heard.has(video)) continue;
      missing.push(video);
      if (firstOnly) return missing;
    }
  }
  return missing;
};

export const missingMenuSound = (
  db: LibraryDatabase,
  ids: readonly number[],
  videos: readonly string[],
  playlists: readonly number[] = [],
): boolean =>
  (ids.length > 0 && db.all(sql`${librarySoundGaps(ids)} LIMIT 1`).length > 0) ||
  videoSoundGaps(db, videos, playlists, true).length > 0;

/** Plan every song's Fix Song in advance so holding a native list item needs no read (#2252). */
export const menuSoundGaps = (
  db: LibraryDatabase,
  ids: readonly number[],
  videos: readonly string[],
): { readonly ids: number[]; readonly videos: string[] } => ({
  ids:
    ids.length === 0
      ? []
      : db
          .all<{ id: number }>(sql`SELECT DISTINCT id FROM (${librarySoundGaps(ids)}) ORDER BY id`)
          .map((row) => row.id),
  videos: videoSoundGaps(db, videos, [], false),
});

export const DJ_LIBRARY_MOOD_MISS_TTL_MS = DJ_MOOD_MISS_TTL_MS;
export const DJ_LIBRARY_MOOD_PAGE_SIZE = 40;

export interface DjLibraryMoodSong {
  readonly trackId: number;
  readonly isrc: string;
  readonly recording: string;
}

type Evidence = Partial<
  Record<
    SoundField,
    {
      value: number;
      at: number;
      source: "reccobeats" | "dj-library" | "dj-video";
      confidence: "isrc" | "video";
      version: 1;
    } | null
  >
>;

/** Each committed page drops out of the due set. Reserve every fourth slot for old tracks. */
export const pendingDjLibraryMoodSongs = (
  db: LibraryDatabase,
  afterTrackId: number,
  now: number,
  limit = DJ_LIBRARY_MOOD_PAGE_SIZE,
  demand?: { readonly paths: readonly string[]; readonly videos: readonly string[] },
): DjLibraryMoodSong[] =>
  db.all<DjLibraryMoodSong>(sql`WITH due AS (
    SELECT coalesce(min(i.id) FILTER (WHERE i.id>0), min(i.id)) AS trackId, i.code AS isrc, i.recording,
      max(CASE WHEN i.video_id IN (SELECT value FROM json_each(${JSON.stringify(demand?.videos ?? [])}))
        OR i.path IN (SELECT value FROM json_each(${JSON.stringify(demand?.paths ?? [])}))
        THEN 9007199254740991 ELSE max(coalesce(pt.last_played_at,0),coalesce(c.last_seen_at,0)) END) AS priority
    FROM sound_lookup_identity i
    LEFT JOIN sound_profiles p USING(recording)
    LEFT JOIN library_video_sound v ON v.id=i.id
    LEFT JOIN song_files sf ON sf.track_id=i.id
    LEFT JOIN song_totals pt ON pt.song_id=sf.song_id
    LEFT JOIN candidate_songs c ON c.video_id=i.video_id
    WHERE (i.id > ${afterTrackId} OR (${afterTrackId}=0 AND i.id<0)) AND i.code GLOB '[A-Z][A-Z][A-Z0-9][A-Z0-9][A-Z0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'
      AND v.id IS NULL AND (p.recording IS NULL OR (
        (json_extract(p.evidence,'$.energy.value') IS NULL OR
         json_extract(p.evidence,'$.acousticness.value') IS NULL OR
         json_extract(p.evidence,'$.valence.value') IS NULL)
        AND p.checked_at <= ${now} - CASE WHEN p.failures BETWEEN 1 AND ${DJ_MOOD_MAX_FAILURES - 1}
          THEN ${DJ_MOOD_RETRY_MS} ELSE ${DJ_MOOD_MISS_TTL_MS} END))
    GROUP BY i.recording
  ), ranked AS (
    SELECT *, row_number() OVER (ORDER BY priority DESC,trackId) AS recent,
      row_number() OVER (ORDER BY trackId) AS oldest FROM due
  )
  SELECT trackId,isrc,recording FROM ranked ORDER BY min(recent*4-3,oldest*12),trackId LIMIT ${limit}`);

export interface DjLibraryMoodFeatureWrite {
  readonly trackId: number;
  readonly isrc: string;
  readonly recording?: string;
  readonly features: SoundProfile | null;
  readonly checkedAt: number;
  readonly failed?: boolean;
}

/** Re-read identity in the transaction. Fill absent fields only, preserving dates and clears. */
export const keepDjLibraryMoodFeatures = (
  db: LibraryDatabase,
  writes: readonly DjLibraryMoodFeatureWrite[],
): void => {
  db.transaction((tx) => {
    for (const write of writes) {
      const row = tx.get<{
        recording: string;
        evidence: string | null;
        failures: number | null;
      }>(sql`
        SELECT i.recording,p.evidence,p.failures FROM sound_lookup_identity i
        LEFT JOIN sound_profiles p USING(recording) WHERE i.id=${write.trackId} AND i.code=${write.isrc}`);
      if (!row || (write.recording !== undefined && row.recording !== write.recording)) continue;
      const evidence: Evidence = JSON.parse(row.evidence ?? "{}");
      for (const field of soundFields) {
        const value = write.features?.[field];
        if (value !== undefined && !evidence[field])
          evidence[field] = {
            value,
            at: write.checkedAt,
            source: "reccobeats",
            confidence: "isrc",
            version: 1,
          };
      }
      const failures = write.failed ? ((row.failures ?? 0) % DJ_MOOD_MAX_FAILURES) + 1 : 0;
      tx.run(sql`INSERT INTO sound_profiles(recording,evidence,checked_at,failures,attempts)
        VALUES(${row.recording},${JSON.stringify(evidence)},${write.checkedAt},${failures},1)
        ON CONFLICT(recording) DO UPDATE SET evidence=excluded.evidence,checked_at=excluded.checked_at,
          failures=excluded.failures, attempts=attempts+1`);
    }
  });
};

export const librarySoundProfiles = (db: LibraryDatabase): ReadonlyMap<number, Evidence> => {
  const profiles = new Map<number, Evidence>();
  for (const row of db.all<{ id: number; evidence: string }>(sql`
    SELECT id,evidence FROM library_sound_identity JOIN sound_profiles USING(recording)`))
    profiles.set(row.id, JSON.parse(row.evidence));
  for (const row of db.all<DjAudioFeatures & { id: number; checked_at: number }>(
    sql`SELECT * FROM library_video_sound`,
  )) {
    const evidence = profiles.get(row.id) ?? {};
    for (const field of ["energy", "valence", "acousticness", "mode"] as const)
      evidence[field] = {
        value: row[field],
        at: row.checked_at,
        source: "dj-video",
        confidence: "video",
        version: 1,
      };
    profiles.set(row.id, evidence);
  }
  return profiles;
};

/** DJ still requires mode. Its single replayable read prefers video evidence. */
export const djLibraryMoodFeatureRows = (
  db: LibraryDatabase,
  includePartial = false,
): DjMoodFeatureRow[] =>
  db.all<DjMoodFeatureRow>(sql`SELECT id, energy, valence, acousticness, mode FROM (
      SELECT CAST(i.id AS TEXT) AS id, json_extract(evidence,'$.energy.value') AS energy,
        json_extract(evidence,'$.valence.value') AS valence,
        json_extract(evidence,'$.acousticness.value') AS acousticness,
        json_extract(evidence,'$.mode.value') AS mode, 0 AS stream
        FROM library_sound_identity i JOIN sound_profiles USING(recording)
      UNION ALL
      SELECT CAST(id AS TEXT), energy,valence,acousticness,mode,1 FROM library_video_sound)
    WHERE ${includePartial ? 1 : 0} OR (energy IS NOT NULL AND valence IS NOT NULL AND acousticness IS NOT NULL AND mode IS NOT NULL)
    ORDER BY stream`);

export function* transitionFeatureSteps(
  rows: Iterable<DjMoodFeatureRow>,
): Generator<void, ReadonlyMap<string, TransitionSound>> {
  const profiles = new Map<string, TransitionSound>();
  for (const { id, energy, valence, acousticness } of rows) {
    profiles.set(id, { energy, valence, acousticness });
    yield;
  }
  return profiles;
}

export const selectDjLibraryMoodFeatures = (
  db: LibraryDatabase,
): ReadonlyMap<string, DjAudioFeatures> =>
  finishSteps(djMoodFeaturesSteps(djLibraryMoodFeatureRows(db)));

export class RejectedCodes extends Error {}

/** Only this worker boundary sees the provider. No titles, video ids or files leave the device. */
export const librarySoundPage = async (
  page: readonly DjLibraryMoodSong[],
  ports: {
    enabled: () => boolean;
    pace: () => Promise<void>;
    request: (codes: readonly string[]) => Promise<readonly unknown[]>;
    rejected?: (error: unknown) => boolean;
    now: () => number;
  },
): Promise<DjLibraryMoodFeatureWrite[] | null> => {
  if (!ports.enabled() || !page.length) return null;
  const codes = [...new Set(page.map((song) => song.isrc))];
  await ports.pace();
  if (!ports.enabled()) return null;
  let found: ReadonlyMap<string, SoundProfile> | null;
  try {
    found = soundProfilesByIsrc(await ports.request(codes));
  } catch (error) {
    if (ports.rejected?.(error) && codes.length > 1) {
      const left = new Set(codes.slice(0, Math.floor(codes.length / 2)));
      const first = await librarySoundPage(
        page.filter((song) => left.has(song.isrc)),
        ports,
      );
      if (!first) return null;
      const rest = await librarySoundPage(
        page.filter((song) => !left.has(song.isrc)),
        ports,
      );
      return rest ? [...first, ...rest] : null;
    }
    found = null;
  }
  if (!ports.enabled()) return null;
  const checkedAt = ports.now();
  return page.map((song) => ({
    ...song,
    features: found?.get(song.isrc) ?? null,
    checkedAt,
    failed: found === null,
  }));
};
