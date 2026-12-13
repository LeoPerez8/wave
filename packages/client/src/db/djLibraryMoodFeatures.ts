/** Device-local Library sound evidence. Only exact copies can borrow a file's trusted tag. */
import { sql } from "drizzle-orm";
import {
  djMoodFeaturesSteps,
  finishSteps,
  soundProfilesByIsrc,
  soundFields,
  type SoundField,
  type SoundProfile,
  type DjAudioFeatures,
  type DjMoodFeatureRow,
} from "@wave/core";
import type { LibraryDatabase } from "./database.ts";
import { DJ_MOOD_MAX_FAILURES, DJ_MOOD_MISS_TTL_MS, DJ_MOOD_RETRY_MS } from "./djMoodFeatures.ts";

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
    SELECT min(i.id) AS trackId, i.code AS isrc, i.recording,
      max(CASE WHEN i.video_id IN (SELECT value FROM json_each(${JSON.stringify(demand?.videos ?? [])}))
        OR i.path IN (SELECT value FROM json_each(${JSON.stringify(demand?.paths ?? [])}))
        THEN 9007199254740991 ELSE max(coalesce(pt.last_played_at,0),coalesce(c.last_seen_at,0)) END) AS priority
    FROM library_sound_identity i
    LEFT JOIN sound_profiles p USING(recording)
    LEFT JOIN library_video_sound v ON v.id=i.id
    LEFT JOIN play_totals pt ON pt.track_id=i.id
    LEFT JOIN candidate_songs c ON c.video_id=i.video_id
    WHERE i.id > ${afterTrackId} AND i.code GLOB '[A-Z][A-Z][A-Z0-9][A-Z0-9][A-Z0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'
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
        SELECT i.recording,p.evidence,p.failures FROM library_sound_identity i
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
export const djLibraryMoodFeatureRows = (db: LibraryDatabase): DjMoodFeatureRow[] =>
  db.all<DjMoodFeatureRow>(sql`SELECT id, energy, valence, acousticness, mode FROM (
      SELECT CAST(i.id AS TEXT) AS id, json_extract(evidence,'$.energy.value') AS energy,
        json_extract(evidence,'$.valence.value') AS valence,
        json_extract(evidence,'$.acousticness.value') AS acousticness,
        json_extract(evidence,'$.mode.value') AS mode, 0 AS stream
        FROM library_sound_identity i JOIN sound_profiles USING(recording)
      UNION ALL
      SELECT CAST(id AS TEXT), energy,valence,acousticness,mode,1 FROM library_video_sound)
    WHERE energy IS NOT NULL AND valence IS NOT NULL AND acousticness IS NOT NULL AND mode IS NOT NULL
    ORDER BY stream`);

export const selectDjLibraryMoodFeatures = (
  db: LibraryDatabase,
): ReadonlyMap<string, DjAudioFeatures> =>
  finishSteps(djMoodFeaturesSteps(djLibraryMoodFeatureRows(db)));

/** Only this worker boundary sees the provider. No titles, video ids or files leave the device. */
export const librarySoundPage = async (
  page: readonly DjLibraryMoodSong[],
  ports: {
    enabled: () => boolean;
    pace: () => Promise<void>;
    request: (codes: readonly string[]) => Promise<readonly unknown[]>;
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
  } catch {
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
