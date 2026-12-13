/** Pure metrics for measuring usable evidence in replayed radio queues (#2143). */

import {
  completeMagicRadioBatch,
  magicSeedProfile,
  magicYtSong,
  rankRadioSongs,
  startMagicQueue,
  ytTrackId,
} from "../../packages/core/src/index.ts";

interface CapturedSong {
  videoId: string;
  artists: string[];
  title: string;
  album: string | null;
  durationMs: number;
  explicit: boolean;
  video: boolean;
}
export interface CapturedPage {
  seed: CapturedSong;
  page: CapturedSong[];
}
export interface KnownRecording extends QueueSong {
  genres: readonly string[];
  genreHints?: readonly string[];
}

/** Rebuild a first streamed batch, without inventing playback history or stitching independent seeds. */
export function replayPage(
  id: string,
  pool: CapturedPage,
  known: ReadonlyMap<string, KnownRecording>,
): QueueSession {
  const { seed, page } = pool;
  const trackId = ytTrackId(seed.videoId);
  const initial = magicYtSong(
    { trackId, artists: seed.artists },
    () => null,
    known.get(seed.videoId),
  );
  const started = startMagicQueue({ kind: "track", id: trackId, title: seed.title }, [initial], {
    id,
    random: () => 0,
    ytShare: 1,
  });
  if (!started) throw new Error("Cannot start captured seed");
  const { session } = started;
  const songs = page
    .filter((song) => !song.video)
    .map((song) => ({ ...song, albumId: null, artworkUrl: null }));
  const ranked = rankRadioSongs(
    { artists: seed.artists, profile: magicSeedProfile(session) },
    { pages: [{ id, artists: seed.artists, songs }], streamGenresOf: (key) => known.get(key) },
    { exclude: new Set(session.used), faithfulness: 3, popularity: 3 },
  );
  const batch = completeMagicRadioBatch(session, ranked, []);
  const entry = (videoId: string): QueueSong =>
    known.get(videoId) ?? { recording: "video:" + videoId, evidence: [] };
  return {
    id,
    batches: [
      {
        id: "first",
        songs: [entry(seed.videoId), ...batch.songs.map((item) => entry(item.song!.videoId))],
      },
    ],
  };
}

export interface SoundFeatures {
  readonly energy: number;
  readonly valence: number;
  readonly acousticness: number;
  readonly mode: 0 | 1;
}

export interface QueueEvidence {
  readonly origin: string;
  readonly family?: string;
  readonly style?: string;
  /** All explicit styles of this recording, retained alongside the legacy first-style field. */
  readonly styles?: readonly string[];
  readonly provisional?: boolean;
}

export interface QueueSong {
  /** A local recording key; never included in the aggregate report. */
  readonly recording: string;
  readonly evidence: readonly QueueEvidence[];
  readonly features?: Readonly<Record<string, SoundFeatures | null>>;
}

export interface QueueBatch {
  readonly id: string;
  readonly songs: readonly QueueSong[];
}

export interface QueueSession {
  readonly id: string;
  readonly batches: readonly QueueBatch[];
}

export interface OriginCoverage {
  readonly recordings: number;
  readonly families: number;
  readonly styles: number;
  readonly provisionalHints: number;
  readonly soundFeatures: number;
}

export interface QueueSummary {
  readonly sessions: number;
  readonly batches: number;
  readonly queueEntries: number;
  readonly recordings: number;
  readonly adjacentPairs: number;
  readonly comparablePairs: {
    readonly family: number;
    readonly style: number;
    readonly provisionalHint: number;
    readonly soundFeatures: number;
  };
  readonly byOrigin: Readonly<Record<string, OriginCoverage>>;
  /** Session and batch order, kept local beside the per-recording source data. */
  readonly orders: readonly {
    readonly session: string;
    readonly batches: readonly { readonly batch: string; readonly recordings: readonly string[] }[];
  }[];
}

const hasFeature = (features: SoundFeatures | null | undefined): boolean =>
  features !== null &&
  features !== undefined &&
  Number.isFinite(features.energy) &&
  Number.isFinite(features.valence) &&
  Number.isFinite(features.acousticness) &&
  (features.mode === 0 || features.mode === 1);

/**
 * Counts evidence coverage by origin and comparable adjacent edges. Batches are flattened only
 * within a session, so an append boundary is measured while separate sessions stay independent.
 */
export const summarizeQueues = (sessions: readonly QueueSession[]): QueueSummary => {
  const byOrigin = new Map<
    string,
    {
      recordings: Set<string>;
      families: Set<string>;
      styles: Set<string>;
      provisionalHints: Set<string>;
      soundFeatures: Set<string>;
    }
  >();
  const edges: [QueueSong, QueueSong][] = [];
  let batches = 0;
  let queueEntries = 0;
  const uniqueRecordings = new Set<string>();

  const note = (song: QueueSong) => {
    queueEntries++;
    uniqueRecordings.add(song.recording);
    const evidenceByOrigin = new Map<string, QueueEvidence[]>();
    for (const evidence of song.evidence) {
      const rows = evidenceByOrigin.get(evidence.origin) ?? [];
      rows.push(evidence);
      evidenceByOrigin.set(evidence.origin, rows);
    }
    const featureOrigins = Object.entries(song.features ?? {})
      .filter(([, feature]) => hasFeature(feature))
      .map(([origin]) => origin);
    for (const origin of new Set([...evidenceByOrigin.keys(), ...featureOrigins])) {
      const rows = evidenceByOrigin.get(origin) ?? [];
      const counts = byOrigin.get(origin) ?? {
        recordings: new Set<string>(),
        families: new Set<string>(),
        styles: new Set<string>(),
        provisionalHints: new Set<string>(),
        soundFeatures: new Set<string>(),
      };
      counts.recordings.add(song.recording);
      if (rows.some((row) => row.family !== undefined)) counts.families.add(song.recording);
      if (rows.some((row) => row.style !== undefined || (row.styles?.length ?? 0) > 0))
        counts.styles.add(song.recording);
      if (rows.some((row) => row.provisional === true)) counts.provisionalHints.add(song.recording);
      if (featureOrigins.includes(origin)) counts.soundFeatures.add(song.recording);
      byOrigin.set(origin, counts);
    }
  };

  const orders = sessions.map((session) => {
    const flattened: QueueSong[] = [];
    const sessionBatches = session.batches.map((batch) => {
      batches++;
      flattened.push(...batch.songs);
      for (const song of batch.songs) note(song);
      return { batch: batch.id, recordings: batch.songs.map((song) => song.recording) };
    });
    for (let at = 1; at < flattened.length; at++) edges.push([flattened[at - 1]!, flattened[at]!]);
    return { session: session.id, batches: sessionBatches };
  });

  const comparablePairs = { family: 0, style: 0, provisionalHint: 0, soundFeatures: 0 };
  for (const [left, right] of edges) {
    // The normalized taxonomy is shared even when the two tracks came from different catalogs.
    const both = (matches: (row: QueueEvidence) => boolean) =>
      left.evidence.some(matches) && right.evidence.some(matches);
    if (both((row) => !!row.family)) comparablePairs.family++;
    if (
      left.evidence.some((row) => row.style !== undefined || (row.styles?.length ?? 0) > 0) &&
      right.evidence.some((row) => row.style !== undefined || (row.styles?.length ?? 0) > 0)
    )
      comparablePairs.style++;
    if (both((row) => row.provisional === true)) comparablePairs.provisionalHint++;
    let featuresComparable = false;
    for (const [origin, feature] of Object.entries(left.features ?? {}))
      if (hasFeature(feature) && hasFeature(right.features?.[origin])) featuresComparable = true;
    if (featuresComparable) comparablePairs.soundFeatures++;
  }

  return {
    sessions: sessions.length,
    batches,
    queueEntries,
    recordings: uniqueRecordings.size,
    adjacentPairs: edges.length,
    comparablePairs,
    byOrigin: Object.fromEntries(
      [...byOrigin]
        .toSorted(([a], [b]) => a.localeCompare(b))
        .map(([origin, counts]) => [
          origin,
          {
            recordings: counts.recordings.size,
            families: counts.families.size,
            styles: counts.styles.size,
            provisionalHints: counts.provisionalHints.size,
            soundFeatures: counts.soundFeatures.size,
          },
        ]),
    ),
    orders,
  };
};

/** Deterministic JSON for reproducing totals and baseline orders. */
export const canonicalJson = (value: unknown): string => JSON.stringify(value);
