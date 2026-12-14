import {
  sharedSoundDimensions,
  featureDistance,
  type MagicQueueTransitionSong,
} from "./magicQueueTransitions.ts";
import type { SoundField } from "./isrcTag.ts";

export type MagicReserveSound = Partial<Record<SoundField, number | null>>;
export interface MagicReserveSong extends MagicQueueTransitionSong {
  readonly available: boolean;
  readonly recordingId: string | null;
  readonly source: "stream" | "library";
  readonly providerPosition: number | null;
  /** Normalized to [0,1] by the caller, absent when unknown. */
  readonly taste?: number;
}
export interface MagicReserveOptions {
  /** Accepted track ids in original order. The seed plays separately. */
  readonly baseline: readonly string[];
  /** Existing adjacent-swap proposal, subject to the same constraints. */
  readonly prior?: readonly string[];
  readonly seedTrackId: string;
  readonly precedingTrackId: string;
  readonly precedingArtists: readonly string[];
  /** Include magicRadioExclusions and known yt: aliases of local exclusions absent from candidates. */
  readonly excluded: ReadonlySet<string>;
  readonly features: ReadonlyMap<string, MagicReserveSound>;
}

/**
 * Offline experiment over ranked, captured recommendations. Keep the accepted
 * batch as a fallback and search at most 64 prefixes per depth. Source and pool
 * quotas may move within a priority tier. The caller supplies nine places for a
 * start, ten for an append, or fewer when the original batch was short.
 *
 * Utilities are unnormalized sums. A channel missing throughout the reserve
 * leaves the remaining weights proportional (the denominator is common to all
 * complete paths). Within a channel, missing evidence earns no credit. Dividing
 * each pick by only its known weights would reward losing weak measurements.
 */
export function selectMagicReserve<S extends MagicReserveSong>(
  candidates: readonly S[],
  options: MagicReserveOptions,
): readonly S[] {
  return compareMagicReserve(candidates, options).songs;
}

export function compareMagicReserve<S extends MagicReserveSong>(
  candidates: readonly S[],
  options: MagicReserveOptions,
): {
  readonly songs: readonly S[];
  readonly reason: "improved" | "search-exhausted" | "constraints" | "no-gain";
} {
  const excluded = new Set([...options.excluded, options.seedTrackId, options.precedingTrackId]);
  // Even an unavailable Library file can identify the stream to exclude.
  for (const s of candidates) {
    if (s.recordingId && excluded.has(s.trackId)) excluded.add("yt:" + s.recordingId);
  }
  const eligible = candidates.filter(
    (s) =>
      s.available &&
      Number.isFinite(s.score) &&
      !excluded.has(s.trackId) &&
      (!s.recordingId || !excluded.has("yt:" + s.recordingId)),
  );
  const baseline: S[] = [];
  for (const id of options.baseline.slice(0, 10)) {
    const row = eligible.find((s) => s.trackId === id);
    if (row && !baseline.some((s) => same(s, row))) baseline.push(row);
  }

  const pool = [
    ...baseline,
    ...eligible
      .filter((s) => !baseline.some((b) => same(s, b)))
      // oxlint-disable-next-line unicorn/no-array-sort -- sort the fresh filter result on Hermes
      .sort((a, b) => b.score - a.score),
  ].slice(0, 50);
  const profile = (id: string) => options.features.get(id);
  const edges = new Map(
    [options.precedingTrackId, ...pool.map((s) => s.trackId)].map((id) => [
      id,
      new Map(pool.map((s) => [s, affinity(profile(id), profile(s.trackId))])),
    ]),
  );
  const info = new Map(
    pool.map((s) => {
      const seed = affinity(profile(options.seedTrackId), profile(s.trackId));
      const rank = s.providerPosition;
      const provider =
        rank !== null && Number.isFinite(rank) && rank >= 0 ? 1 / (1 + rank / 10) : 0;
      const taste = valid(s.taste) ? s.taste : 0;
      return [
        s,
        {
          seed,
          base: 30 * taste + 25 * seed.value + 10 * provider,
          quota: baseline.filter((b) => group(b, s)).length,
        },
      ];
    }),
  );
  const empty = {
    path: [] as S[],
    score: 0,
    seed: 0,
    repeats: 0,
    distinct: 0,
    utility: 0,
  };
  type State = typeof empty;
  const extend = (state: State, s: S): State => {
    const previous = state.path.at(-1)?.trackId ?? options.precedingTrackId;
    const edge = edges.get(previous)!.get(s)!;
    const { seed, base } = info.get(s)!;
    const artists = state.path.at(-1)?.artists ?? options.precedingArtists;
    const repeat = s.artists.some((a) => artists.includes(a));
    const fresh =
      s.artists.length > 0 &&
      !repeat &&
      !state.path.some((p) => p.artists.some((a) => s.artists.includes(a)));
    return {
      path: [...state.path, s],
      score: state.score + s.score,
      seed: state.seed + seed.value,
      repeats: state.repeats + Number(repeat),
      distinct: state.distinct + Number(fresh),
      utility: state.utility + base + 25 * edge.value + 10 * Number(fresh),
    };
  };
  const original = baseline.reduce(extend, empty);
  const minimumScore = original.score - 0.05 * Math.abs(original.score);
  // Bound a prefix by filling its open places with the best unused scores.
  // Ignoring quotas here only overestimates what can still be achieved.
  // oxlint-disable-next-line unicorn/no-array-sort -- sort a copy on Hermes
  const ranked = [...pool].sort((a, b) => b.score - a.score);
  function feasible(state: State) {
    let remaining = baseline.length - state.path.length;
    let upper = state.score;
    for (const s of ranked) {
      if (remaining === 0) break;
      if (state.path.some((p) => same(p, s))) continue;
      upper += s.score;
      remaining--;
    }
    return remaining === 0 && upper + 1e-9 >= minimumScore;
  }
  // Reserve both endpoints of measured transitions before giving an
  // optional position one of the few remaining profiles.
  const required = baseline.map((s, i) => {
    const incoming = edges.get(baseline[i - 1]?.trackId ?? options.precedingTrackId)!.get(s)!;
    const outgoing = edges.get(s.trackId)!.get(baseline[i + 1]!);
    return [...new Set([...incoming.keys, ...(outgoing?.keys ?? []), ...info.get(s)!.seed.keys])];
  });
  const measured = new Set(
    pool.filter((s) => sharedSoundDimensions([profile(s.trackId)]).length >= 2),
  );
  let beam = [empty];
  for (const [i, slot] of baseline.entries()) {
    const next: State[] = [];
    const needed = required.slice(i + 1).filter((keys) => keys.length > 0).length;
    const allowed = pool.filter((s) => {
      const fields = sharedSoundDimensions([profile(s.trackId)]);
      return required[i]!.every((k) => fields.includes(k));
    });
    for (const state of beam) {
      const spare = measured.size - state.path.filter((s) => measured.has(s)).length - needed;
      for (const s of allowed) {
        if (spare === 0 && measured.has(s)) continue;
        if (s.priority !== slot.priority || state.path.some((p) => same(s, p))) continue;
        if (state.path.filter((p) => group(p, s)).length >= info.get(s)!.quota) continue;
        const candidate = extend(state, s);
        if (candidate.repeats <= original.repeats && feasible(candidate)) next.push(candidate);
      }
    }
    // oxlint-disable-next-line unicorn/no-array-sort -- sort the new frontier on Hermes
    const sorted = next.sort((a, b) => b.utility - a.utility);
    beam = sorted.slice(0, 64);
    const prior = options.prior;
    if (prior) {
      const prefix = sorted.find((x) => x.path.every((s, j) => s.trackId === prior[j]));
      if (prefix && !beam.includes(prefix)) beam[63] = prefix;
    }
  }
  const artists = (songs: readonly S[]) => new Set(songs.flatMap((s) => s.artists)).size;
  const originalArtists = artists(baseline);
  // Match the replay's 1/rank drift on the original measured positions.
  // Newly measurable positions cannot dilute drift on those already known.
  const drift = (path: readonly S[]) =>
    path.reduce((sum, s, i) => {
      const keys = info.get(baseline[i]!)!.seed.keys;
      if (!keys.length) return sum;
      return (
        sum + featureDistance(profile(options.seedTrackId)!, profile(s.trackId)!, keys) / (i + 1)
      );
    }, 0);
  const originalDrift = drift(baseline);
  const best = beam.find(
    (x) =>
      x.seed + 1e-9 >= original.seed &&
      drift(x.path) <= originalDrift + 1e-9 &&
      x.distinct >= original.distinct &&
      x.score >= minimumScore &&
      artists(x.path) >= originalArtists,
  );
  if (best && best.utility > original.utility + 1e-9)
    return { songs: best.path, reason: "improved" };
  return {
    songs: baseline,
    reason: beam.length === 0 ? "search-exhausted" : !best ? "constraints" : "no-gain",
  };
}
const group = (a: MagicReserveSong, b: MagicReserveSong) =>
  a.pool === b.pool && a.source === b.source && a.priority === b.priority;
const video = (s: MagicReserveSong) =>
  s.recordingId ?? (s.trackId.startsWith("yt:") ? s.trackId.slice(3) : null);
const same = (a: MagicReserveSong, b: MagicReserveSong) => {
  const id = video(a);
  return a.trackId === b.trackId || (!!id && id === video(b));
};

const weights = {
  energy: 2,
  valence: 1,
  acousticness: 1,
  danceability: 1,
  tempo: 1,
  instrumentalness: 0.5,
  speechiness: 0.5,
  liveness: 0.5,
} as const;
const fields = Object.keys(weights) as (keyof typeof weights)[];
const valid = (x: number | null | undefined): x is number =>
  typeof x === "number" && x >= 0 && x <= 1;

// Fixed support keeps a missing dimension from hiding a measured jump.
// Ignore key/mode: numeric distance is not harmonic distance.
function affinity(a?: MagicReserveSound, b?: MagicReserveSound) {
  let gain = 0,
    count = 0,
    core = 0;
  if (a && b)
    for (const key of fields) {
      const left = a[key],
        right = b[key];
      let distance: number;
      if (key === "tempo") {
        if (!left || !right || left < 30 || right < 30 || left > 300 || right > 300) continue;
        distance = Math.min(1, Math.abs(Math.log2(left / right)));
      } else {
        if (!valid(left) || !valid(right)) continue;
        distance = Math.abs(left - right);
      }
      gain += weights[key] * (1 - distance);
      count++;
      if (key === "energy" || key === "valence" || key === "acousticness") core++;
    }
  return {
    value: count >= 2 ? gain / 7.5 : 0,
    keys: core >= 2 ? sharedSoundDimensions([a, b]) : [],
  };
}
