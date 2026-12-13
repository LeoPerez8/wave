/** Pure metrics for measuring usable evidence in replayed radio queues (#2143). */

import {
  completeMagicRadioBatch,
  magicSeedProfile,
  magicYtSong,
  rankRadioSongs,
  startMagicQueue,
  ytTrackId,
  magicQueueTransitionOrder,
  type MagicQueueTransitionSong,
  type DjAudioFeatures,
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
  const styleEvidence = (videoId: string): readonly string[] => {
    const source = known.get(videoId);
    if (!source) return [];
    const retained = source.evidence.flatMap((row) => [
      ...(row.styles ?? []),
      ...(row.style ? [row.style] : []),
    ]);
    return [...new Set(retained)];
  };
  return {
    id,
    transitionCase: {
      session: id,
      seed: {
        trackId,
        recording: entry(seed.videoId).recording,
        artists: initial.artists,
        pool: "stream",
        priority: 0,
        score: Number.POSITIVE_INFINITY,
        ...(styleEvidence(seed.videoId).length ? { styles: styleEvidence(seed.videoId) } : {}),
        ...(known.get(seed.videoId)?.features
          ? { features: known.get(seed.videoId)!.features }
          : {}),
      },
      candidates: batch.songs.flatMap(({ song: candidate }) => {
        if (!candidate) return [];
        const knownSong = known.get(candidate.videoId);
        return [
          {
            trackId: ytTrackId(candidate.videoId),
            recording: entry(candidate.videoId).recording,
            artists: candidate.artists,
            pool: "stream",
            priority: 0,
            score: ranked.find((row) => row.trackId === ytTrackId(candidate.videoId))?.score ?? 0,
            ...(styleEvidence(candidate.videoId).length
              ? { styles: styleEvidence(candidate.videoId) }
              : {}),
            ...(knownSong?.features ? { features: knownSong.features } : {}),
          },
        ];
      }),
    },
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
  readonly transitionCase?: TransitionCase;
}

export type TransitionVariant = "baseline" | "styles" | "features" | "combined";
export interface TransitionCandidate extends MagicQueueTransitionSong {
  readonly recording: string;
  readonly styles?: readonly string[];
  readonly features?: Readonly<Record<string, SoundFeatures | null>>;
}
export interface TransitionCase {
  readonly session: string;
  readonly seed: TransitionCandidate;
  readonly candidates: readonly TransitionCandidate[];
}
export interface TransitionResult {
  readonly variant: TransitionVariant;
  readonly sessions: readonly {
    session: string;
    baseline: readonly string[];
    order: readonly string[];
  }[];
  readonly changedTransitions: number;
  readonly comparableTransitions: number;
  readonly candidateTransitions: number;
  readonly displacedCandidates: number;
  readonly changedShare: number;
  readonly jumpsAboveHalfBefore: number | null;
  readonly jumpsAboveHalfAfter: number | null;
  readonly adjacentArtistRepeatsBefore: number;
  readonly adjacentArtistRepeatsAfter: number;
  readonly constraintViolations: number;
  readonly elapsedMs: number;
}

const styleGap = (a: readonly string[], b: readonly string[]): number | null => {
  if (a.length === 0 || b.length === 0) return null;
  const left = new Set(a);
  const right = new Set(b);
  const intersection = [...left].filter((style) => right.has(style)).length;
  return 1 - intersection / (left.size + right.size - intersection);
};
const featureGap = (a: SoundFeatures | undefined, b: SoundFeatures | undefined): number | null =>
  a === undefined || b === undefined
    ? null
    : 0.5 * Math.abs(a.energy - b.energy) +
      0.25 * Math.abs(a.valence - b.valence) +
      0.25 * Math.abs(a.acousticness - b.acousticness);
const transitionGap = (
  a: TransitionCandidate,
  b: TransitionCandidate,
  variant: TransitionVariant,
): number | null => {
  const style = variant === "features" ? null : styleGap(a.styles ?? [], b.styles ?? []);
  const feature =
    variant === "styles"
      ? null
      : featureGap(a.features?.dj ?? undefined, b.features?.dj ?? undefined);
  if (variant === "baseline") return null;
  if (style === null) return feature;
  if (feature === null) return style;
  return (style + feature) / 2;
};
const artistRepeat = (a: TransitionCandidate, b: TransitionCandidate): boolean =>
  a.artists.some((artist) => b.artists.includes(artist));

/** Apply the Core transition ordering to identical held-out cases and report only aggregates. */
export const compareTransitions = (
  cases: readonly TransitionCase[],
  variant: TransitionVariant,
  options: {
    readonly randomize?: (
      candidates: readonly TransitionCandidate[],
    ) => readonly TransitionCandidate[];
  } = {},
): TransitionResult => {
  const started = performance.now();
  let changedTransitions = 0;
  let comparableTransitions = 0;
  let candidateTransitions = 0;
  let displacedCandidates = 0;
  let jumpsAboveHalfBefore: number | null = variant === "baseline" ? null : 0;
  let jumpsAboveHalfAfter: number | null = variant === "baseline" ? null : 0;
  let adjacentArtistRepeatsBefore = 0;
  let adjacentArtistRepeatsAfter = 0;
  let constraintViolations = 0;
  const sessions = cases.map(({ session, seed, candidates }) => {
    const base = options.randomize?.(candidates) ?? candidates;
    const styles = new Map<string, readonly string[]>();
    const features = new Map<string, DjAudioFeatures>();
    for (const row of [seed, ...base]) {
      if (row.styles) styles.set(row.trackId, row.styles);
      if (row.features?.dj) features.set(row.trackId, row.features.dj);
    }
    const evidence = {
      ...(variant === "styles" || variant === "combined" ? { styles } : {}),
      ...(variant === "features" || variant === "combined" ? { features } : {}),
    };
    const order =
      variant === "baseline"
        ? base
        : magicQueueTransitionOrder(base, {
            enabled: true,
            precedingTrackId: seed.trackId,
            precedingArtists: seed.artists,
            ...evidence,
            scoreTolerance: 0.05,
            improvementThreshold: 0.05,
          });
    const baseIds = base.map((row) => row.trackId);
    const orderIds = order.map((row) => row.trackId);
    changedTransitions += orderIds.reduce(
      (count, id, at) => count + (id !== baseIds[at] ? 1 : 0),
      0,
    );
    displacedCandidates += orderIds.reduce(
      (count, id, at) => count + Math.abs(baselinePositionFor(baseIds, id) - at),
      0,
    );
    candidateTransitions += base.length;
    const check = (
      rows: readonly TransitionCandidate[],
      after: boolean,
      countCoverage: boolean,
    ) => {
      const edges = [seed, ...rows];
      for (let at = 1; at < edges.length; at++) {
        const left = edges[at - 1]!;
        const right = edges[at]!;
        if (artistRepeat(left, right)) {
          if (after) adjacentArtistRepeatsAfter++;
          else adjacentArtistRepeatsBefore++;
        }
        if (variant !== "baseline") {
          const gap = transitionGap(left, right, variant);
          if (gap !== null) {
            if (countCoverage) comparableTransitions++;
            if (gap > 0.5) {
              if (after) jumpsAboveHalfAfter!++;
              else jumpsAboveHalfBefore!++;
            }
          }
        }
      }
    };
    check(base, false, true);
    check(order, true, false);
    const baselinePosition = new Map(baseIds.map((id, at) => [id, at]));
    if (
      new Set(orderIds).size !== new Set(baseIds).size ||
      orderIds.some(
        (id, at) => !baselinePosition.has(id) || Math.abs(baselinePosition.get(id)! - at) > 1,
      ) ||
      order.some((row, at) => {
        const original = base[baselinePosition.get(row.trackId)!]!;
        return (
          row.pool !== original.pool ||
          row.priority !== original.priority ||
          (row.trackId !== base[at]?.trackId && Math.abs(row.score - base[at]!.score) > 0.05)
        );
      }) ||
      [seed, ...order]
        .slice(1)
        .some(
          (right, at) =>
            artistRepeat([seed, ...order][at]!, right) &&
            !artistRepeat([seed, ...base][at]!, [seed, ...base][at + 1]!),
        )
    )
      constraintViolations++;
    return { session, baseline: baseIds, order: orderIds };
  });
  return {
    variant,
    sessions,
    changedTransitions,
    comparableTransitions,
    candidateTransitions,
    displacedCandidates,
    changedShare: candidateTransitions === 0 ? 0 : changedTransitions / candidateTransitions,
    jumpsAboveHalfBefore: comparableTransitions === 0 ? null : jumpsAboveHalfBefore,
    jumpsAboveHalfAfter: comparableTransitions === 0 ? null : jumpsAboveHalfAfter,
    adjacentArtistRepeatsBefore,
    adjacentArtistRepeatsAfter,
    constraintViolations,
    elapsedMs: performance.now() - started,
  };
};

const baselinePositionFor = (ids: readonly string[], id: string): number => ids.indexOf(id);

/** Create a blinded pair list; labels contain no method names or track metadata. */
export const randomizedBlindPairs = (
  results: readonly TransitionResult[],
  random: () => number,
) => {
  const byVariant = new Map(results.map((result) => [result.variant, result]));
  const base = byVariant.get("baseline");
  const proposed = byVariant.get("combined");
  if (!base || !proposed) return [];
  const changed = base.sessions.flatMap((row, sessionIndex) =>
    row.baseline.flatMap((id, index) =>
      id === proposed.sessions[sessionIndex]?.order[index] ? [] : [{ sessionIndex, index }],
    ),
  );
  const selected = [...changed];
  for (let index = selected.length - 1; index > 0; index--) {
    const at = Math.floor(random() * (index + 1));
    [selected[index], selected[at]] = [selected[at]!, selected[index]!];
  }
  return selected.slice(0, 40).map((edge, index) => ({
    id: `comparison-${index + 1}`,
    session: edge.sessionIndex,
    transition: edge.index,
    order: random() < 0.5 ? (["A", "B"] as const) : (["B", "A"] as const),
    smoothness: null as "A" | "B" | "tie" | null,
    seedFit: null as "A" | "B" | "tie" | null,
  }));
};

export const scoreBlindResponses = (
  responses: readonly {
    readonly smoothness: "A" | "B" | "tie" | null;
    readonly seedFit: "A" | "B" | "tie" | null;
    readonly order: readonly ["A" | "B", "B" | "A"];
  }[],
) => {
  let smoothnessWins = 0;
  let smoothnessLosses = 0;
  let ties = 0;
  let abstentions = 0;
  let seedFitWins = 0;
  let seedFitLosses = 0;
  let seedFitTies = 0;
  for (const response of responses) {
    const proposed = response.order.indexOf("B");
    if (response.smoothness === null || response.seedFit === null) abstentions++;
    if (response.smoothness === "tie") ties++;
    else if (response.smoothness !== null) {
      if (response.order.indexOf(response.smoothness) === proposed) smoothnessWins++;
      else smoothnessLosses++;
    }
    if (response.seedFit !== null && response.seedFit !== "tie") {
      if (response.order.indexOf(response.seedFit) === proposed) seedFitWins++;
      else seedFitLosses++;
    } else if (response.seedFit === "tie") seedFitTies++;
  }
  const covered =
    responses.length === 40 &&
    responses.every((row) => row.smoothness !== null && row.seedFit !== null);
  return {
    comparisons: responses.length,
    smoothnessWins,
    smoothnessLosses,
    ties,
    abstentions,
    seedFitWins,
    seedFitLosses,
    seedFitTies,
    status: !covered
      ? ("inconclusive" as const)
      : smoothnessWins >= 26 && seedFitWins >= seedFitLosses
        ? ("passes" as const)
        : ("does not pass" as const),
  };
};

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
