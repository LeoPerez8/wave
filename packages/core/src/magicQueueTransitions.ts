/** Only an offline experiment until the listening decision is approved. */
export const MAGIC_QUEUE_TRANSITIONS_EXPERIMENT = false;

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
  readonly features?: ReadonlyMap<string, TransitionSound>;
}

export interface MagicQueueTransitionOptions extends MagicQueueTransitionEvidence {
  /** Omitted for the tail-only control. Null means the seed is unknown. */
  readonly seedSound?: TransitionSound | null;
  readonly enabled: boolean;
  /** The actual last playable queue entry immediately before this batch is appended. */
  readonly precedingTrackId: string | null;
  readonly precedingArtists?: readonly string[];
  /** Maximum existing-rank score difference for considering a pair. */
  readonly scoreTolerance?: number;
  /** Required reduction in the known entering/leaving edge distance. */
  readonly improvementThreshold?: number;
}

const dimensions = ["energy", "valence", "acousticness"] as const;
type Dimension = (typeof dimensions)[number];
export type TransitionSound = Partial<Record<Dimension, number | null>>;

export const sharedSoundDimensions = (profiles: readonly (TransitionSound | undefined)[]) =>
  dimensions.filter((key) =>
    profiles.every((profile) => {
      const value = profile?.[key];
      return typeof value === "number" && value >= 0 && value <= 1;
    }),
  );

// Keep the DJ experiment's double weight for energy, normalized over shared dimensions.
export const featureDistance = (
  a: TransitionSound,
  b: TransitionSound,
  keys: readonly Dimension[],
) => {
  let distance = 0;
  let weight = 0;
  for (const key of keys) {
    const w = key === "energy" ? 2 : 1;
    distance += w * Math.abs(a[key]! - b[key]!);
    weight += w;
  }
  return distance / weight;
};

const styleDistance = (a: readonly string[], b: readonly string[]): number | null => {
  if (a.length === 0 || b.length === 0) return null;
  const left = new Set(a);
  const right = new Set(b);
  let shared = 0;
  for (const label of left) if (right.has(label)) shared++;
  const union = left.size + right.size - shared;
  return union === 0 ? null : 1 - shared / union;
};

export const magicTransitionDistance = (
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
  const keys = sharedSoundDimensions([featureA, featureB]);
  const byFeatures =
    featureA === undefined || featureB === undefined || keys.length < 2
      ? null
      : featureDistance(featureA, featureB, keys);
  if (byStyle === null) return byFeatures;
  if (byFeatures === null) return byStyle;
  return (byStyle + byFeatures) / 2;
};

const overlap = (a: readonly string[], b: readonly string[]) =>
  a.some((artist) => b.includes(artist));

/** Radio starts at 10 / (1 + position / 10). Allow nearby ranks, but
 * keep the absolute gap small even with strong taste boosts. Penalized
 * nonpositive scores keep the original narrow margin. */
export const magicTransitionScoresClose = (a: number, b: number, override?: number): boolean => {
  const tolerance = override ?? Math.min(1.5, Math.max(0.05, 0.2 * Math.max(a, b)));
  return (
    Number.isFinite(a) &&
    Number.isFinite(b) &&
    Number.isFinite(tolerance) &&
    Math.abs(a - b) <= tolerance
  );
};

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
  const improvementThreshold = options.improvementThreshold ?? 0.05;

  for (let index = 0; index < ordered.length - 1; index++) {
    const before = ordered[index]!;
    const after = ordered[index + 1]!;
    if (
      moved.has(before.trackId) ||
      moved.has(after.trackId) ||
      before.pool !== after.pool ||
      before.priority !== after.priority ||
      !magicTransitionScoresClose(before.score, after.score, options.scoreTolerance)
    )
      continue;

    const previousId = index === 0 ? options.precedingTrackId : ordered[index - 1]!.trackId;
    const nextId = ordered[index + 2]?.trackId;
    const previous = options.features?.get(previousId);
    const left = options.features?.get(before.trackId);
    const right = options.features?.get(after.trackId);
    const next = nextId === undefined ? undefined : options.features?.get(nextId);
    if (!previous || !left || !right || (nextId !== undefined && !next)) continue;
    const profiles = next ? [previous, left, right, next] : [previous, left, right];
    const seed = options.seedSound;
    if (seed === null) continue;
    if (seed) profiles.push(seed);
    const keys = sharedSoundDimensions(profiles);
    if (keys.length < 2) continue;
    // A smoother transition can advance only a song at least as close to the seed.
    if (seed && featureDistance(seed, right, keys) > featureDistance(seed, left, keys)) continue;
    // The middle edge is symmetric and cancels. Never mix in unvalidated style tags.
    let improvement =
      featureDistance(previous, left, keys) - featureDistance(previous, right, keys);
    if (next) improvement += featureDistance(right, next, keys) - featureDistance(left, next, keys);

    if (!Number.isFinite(improvement) || improvement <= improvementThreshold) continue;
    // A swap cannot add adjacent repeats at either outside edge or inside the pair.
    const previousArtists =
      index === 0 ? (options.precedingArtists ?? []) : ordered[index - 1]!.artists;
    if (
      overlap(previousArtists, after.artists) ||
      overlap(after.artists, before.artists) ||
      overlap(before.artists, ordered[index + 2]?.artists ?? [])
    )
      continue;

    ordered[index] = after;
    ordered[index + 1] = before;
    moved.add(before.trackId);
    moved.add(after.trackId);
  }
  return ordered;
};
