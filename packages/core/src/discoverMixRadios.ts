import { finishSteps } from "./buildSteps.ts";
/**
 * A mix section's mixes out of its seeds' radios read at the same time
 * (docs/spec.md, "Artist mixes", "Genre mixes"): the app reads every seed's
 * radios at once, then the seeds take their songs in seed order, so a new
 * song two radios found stays in the earlier seed's mix and a familiar song
 * in the earlier seed's share, as when the seeds were read one after another.
 */

import {
  blendDiscoverMix,
  DEFAULT_DISCOVER_MIX_LEVEL,
  discoverMixFamiliarPoolSteps,
  type DiscoverMixLevel,
  type DiscoverMixPoolSources,
} from "./discoverMixLevels.ts";
import {
  discoverMix,
  discoverMixSongsSteps,
  type DiscoverLibrarySong,
  type DiscoverMix,
  type DiscoverMixSeed,
  type DiscoverRadioSong,
} from "./discoverMixes.ts";
import { mixPoolIndexOfSteps, type MixPoolIndex } from "./mixPoolIndex.ts";

/** A radio song as a mix keeps it. */
type MixRadioSong = DiscoverRadioSong & { readonly albumId: string | null };

/** A seed's radios as read: interleaved (`interleaveRadios`), every page read. */
export interface DiscoverMixRead<S extends MixRadioSong> {
  readonly seed: DiscoverMixSeed;
  readonly radio: readonly S[];
  /**
   * The songs its familiar share looks at first, in order (the familiar
   * songs its radios played); absent: [radio]. A mix built from the catalog
   * passes the songs its seed's radios brought, as a radio read would have.
   */
  readonly familiar?: readonly S[];
}

/**
 * The mixes [reads] make, in seed order (a seed whose radio couldn't be read
 * is left out of [reads]): each seed's new songs (`discoverMixSongs`) less
 * those an earlier mix has, its familiar share (`discoverMixFamiliarPool`)
 * less what an earlier share keeps at the New music [level] (Balanced by
 * default): a mix claims only the familiar songs it plays at that level, so
 * the mixes after it still find theirs. A seed left with fewer than ten new
 * songs makes no mix, and takes nothing from the seeds after it. A refresh passes
 * the new songs the section showed today as [avoid] (`mixRefreshAvoid`).
 */
export const discoverMixesOfRadios = <S extends MixRadioSong, L extends DiscoverLibrarySong>(
  reads: readonly DiscoverMixRead<S>[],
  options: Pick<DiscoverMixPoolSources<L>, "known" | "library"> & {
    readonly avoid?: ReadonlySet<string>;
    /** The New music level used to reserve each mix's familiar share. */
    readonly level?: DiscoverMixLevel;
  },
): DiscoverMix[] => finishSteps(discoverMixesOfRadiosSteps(reads, options));

export function* discoverMixesOfRadiosSteps<S extends MixRadioSong, L extends DiscoverLibrarySong>(
  reads: readonly DiscoverMixRead<S>[],
  {
    known,
    library,
    avoid,
    level = DEFAULT_DISCOVER_MIX_LEVEL,
  }: Pick<DiscoverMixPoolSources<L>, "known" | "library"> & {
    readonly avoid?: ReadonlySet<string>;
    readonly level?: DiscoverMixLevel;
  },
): Generator<void, DiscoverMix[]> {
  const taken = new Set<string>();
  const takenFamiliar = { tracks: new Set<number>(), videos: new Set<string>() };
  const mixes: DiscoverMix[] = [];
  // One index of the known songs by artist for every seed, kept with the inputs when it can be (#1586).
  let index: MixPoolIndex | undefined;
  if (reads.length > 0) {
    index = yield* mixPoolIndexOfSteps(library, known.nonD, library.pool?.index);
    if (library.pool !== undefined) library.pool.index = index;
  }
  for (const { seed, radio, familiar: played = radio } of reads) {
    const kept = yield* discoverMixSongsSteps([radio], {
      known: known.known,
      taken,
      ...(avoid === undefined ? {} : { avoid }),
    });
    const familiar = yield* discoverMixFamiliarPoolSteps(seed, {
      radio: played,
      known,
      library,
      taken: takenFamiliar,
      length: kept.length,
      ...(index === undefined ? {} : { index }),
    });
    const mix = discoverMix(seed, kept, familiar);
    if (mix === null) continue;
    mixes.push(mix);
    for (const song of mix.songs) taken.add(song.videoId);
    for (const song of blendDiscoverMix(mix, { level }).songs) {
      if (song.source === "library") takenFamiliar.tracks.add(song.track.id);
      else if (song.familiar === true) takenFamiliar.videos.add(song.song.videoId);
    }
  }
  return mixes;
}
