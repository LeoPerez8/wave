import type { DjAudioFeatures } from "./djMood.ts";

/** One already-selected recommendation in an unpublished ordinary batch. */
export interface MagicQueueTransitionSong {
  readonly trackId: string;
  readonly artists: readonly string[];
  /** Preserve the selected source pool (for example, seed or learned radios). */
  readonly pool: string;
  /** Preserve a caller's priority tier; only equal tiers may exchange places. */
  readonly priority: number;
  /** The batch rank's existing score. */
  readonly score: number;
}

/** Cached, caller-supplied labels/features. Missing evidence leaves an edge stable. */
export interface MagicQueueTransitionEvidence {
  readonly styles?: ReadonlyMap<string, readonly string[]>;
  readonly features?: ReadonlyMap<string, DjAudioFeatures>;
}

export interface MagicQueueTransitionOptions extends MagicQueueTransitionEvidence {
  readonly enabled: boolean;
  /** The actual last playable queue entry immediately before this batch is appended. */
  readonly precedingTrackId: string | null;
  /** Maximum existing-rank score difference for considering a pair. */
  readonly scoreTolerance?: number;
  /** Required reduction in the known entering/leaving edge distance. */
  readonly improvementThreshold?: number;
}

const featureDistance = (a: DjAudioFeatures, b: DjAudioFeatures): number =>
  0.5 * Math.abs(a.energy - b.energy) +
  0.25 * Math.abs(a.valence - b.valence) +
  0.25 * Math.abs(a.acousticness - b.acousticness);

const styleDistance = (a: readonly string[], b: readonly string[]): number | null => {
  if (a.length === 0 || b.length === 0) return null;
  const left = new Set(a);
  const right = new Set(b);
  let shared = 0;
  for (const label of left) if (right.has(label)) shared++;
  const union = left.size + right.size - shared;
  return union === 0 ? null : 1 - shared / union;
};

const edgeDistance = (
  a: string,
  b: string,
  evidence: MagicQueueTransitionEvidence,
): number | null => {
  const styleA = evidence.styles?.get(a);
  const styleB = evidence.styles?.get(b);
  const byStyle =
    styleA === undefined || styleB === undefined ? null : styleDistance(styleA, styleB);
  const featureA = evidence.features?.get(a);
  const featureB = evidence.features?.get(b);
  const byFeatures =
    featureA === undefined || featureB === undefined ? null : featureDistance(featureA, featureB);
  if (byStyle === null) return byFeatures;
  if (byFeatures === null) return byStyle;
  return (byStyle + byFeatures) / 2;
};

const primaryArtist = (song: MagicQueueTransitionSong): string | null => song.artists[0] ?? null;

/**
 * Smooths one unpublished batch after its membership and ranking are fixed.
 * Each automatic song can move at most one slot. This function has no storage,
 * I/O, randomness, or dependency on the source of style labels.
 */
export const magicQueueTransitionOrder = <S extends MagicQueueTransitionSong>(
  songs: readonly S[],
  options: MagicQueueTransitionOptions,
): readonly S[] => {
  if (!options.enabled || options.precedingTrackId === null || songs.length < 2) return songs;
  const ordered = [...songs];
  const moved = new Set<string>();
  const scoreTolerance = options.scoreTolerance ?? 0.05;
  const improvementThreshold = options.improvementThreshold ?? 0.05;

  for (let index = 0; index < ordered.length - 1; index++) {
    const before = ordered[index]!;
    const after = ordered[index + 1]!;
    if (
      moved.has(before.trackId) ||
      moved.has(after.trackId) ||
      before.pool !== after.pool ||
      before.priority !== after.priority ||
      Math.abs(before.score - after.score) > scoreTolerance
    )
      continue;

    const previousId = index === 0 ? options.precedingTrackId : ordered[index - 1]!.trackId;
    const nextId = ordered[index + 2]?.trackId;
    const oldEntering = edgeDistance(previousId, before.trackId, options);
    const newEntering = edgeDistance(previousId, after.trackId, options);
    // Unknown entering edges stay in place, even when the next edge is known.
    if (oldEntering === null || newEntering === null) continue;
    let improvement = oldEntering - newEntering;

    if (nextId !== undefined) {
      const oldLeaving = edgeDistance(after.trackId, nextId, options);
      const newLeaving = edgeDistance(before.trackId, nextId, options);
      // Do not disturb an edge if its evidence is incomplete.
      if (oldLeaving === null || newLeaving === null) continue;
      improvement += oldLeaving - newLeaving;
    }

    if (improvement <= improvementThreshold) continue;
    // A swap cannot add adjacent repeats at either outside edge or inside the pair.
    const previousArtist = index === 0 ? null : primaryArtist(ordered[index - 1]!);
    const nextArtist = nextId === undefined ? null : primaryArtist(ordered[index + 2]!);
    const newPrevious = primaryArtist(after);
    const newNext = primaryArtist(before);
    if (
      (previousArtist !== null && previousArtist === newPrevious) ||
      (newPrevious !== null && newPrevious === newNext) ||
      (nextArtist !== null && newNext === nextArtist)
    )
      continue;

    ordered[index] = after;
    ordered[index + 1] = before;
    moved.add(before.trackId);
    moved.add(after.trackId);
  }
  return ordered;
};
