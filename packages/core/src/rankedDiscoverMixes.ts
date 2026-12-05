/** Both apps build Discover's rows from the same ranked, ordered radio pages. */
import { finishSteps } from "./buildSteps.ts";
import { magicArtistKey } from "./magicQueue.ts";
import type { DiscoverLibrarySong, DiscoverMixSeed } from "./discoverMixes.ts";
import type { DiscoverMixPoolSources } from "./discoverMixLevels.ts";
import { artistHopsFrom } from "./djVariety.ts";
import { discoverMixesOfRadiosSteps, type DiscoverMixRead } from "./discoverMixRadios.ts";
import type { MixSliders } from "./mixSliders.ts";
import { rankedDiscoverMixReadSteps } from "./radioMixes.ts";
import type { RadioRankingPage, RadioRankingSources } from "./radioRanking.ts";
import type { YtAlbumSong } from "./ytDiscover.ts";

export interface DiscoverSeedPages {
  readonly seed: DiscoverMixSeed;
  readonly pages: readonly RadioRankingPage[];
}

export const rankedDiscoverMixes = <L extends DiscoverLibrarySong>(
  reads: readonly DiscoverSeedPages[],
  sources: Pick<DiscoverMixPoolSources<L>, "known" | "library"> &
    Pick<RadioRankingSources, "taste" | "profileOf" | "popularityOf" | "disliked">,
  sliders: MixSliders,
  avoid?: ReadonlySet<string>,
) => finishSteps(rankedDiscoverMixesSteps(reads, sources, sliders, avoid));

export function* rankedDiscoverMixesSteps<L extends DiscoverLibrarySong>(
  reads: readonly DiscoverSeedPages[],
  sources: Pick<DiscoverMixPoolSources<L>, "known" | "library"> &
    Pick<RadioRankingSources, "taste" | "profileOf" | "popularityOf" | "disliked">,
  sliders: MixSliders,
  avoid?: ReadonlySet<string>,
) {
  const ranked: DiscoverMixRead<YtAlbumSong & { readonly video: boolean }>[] = [];
  // A step per song ranked, seed after seed: no seed's whole ranking in one step (#1582).
  for (const { seed, pages } of reads) {
    if (pages.length === 0) continue;
    const read = yield* rankedDiscoverMixReadSteps(
      seed,
      { ...sources, pages },
      {
        ...sliders,
        ...(seed.kind === "artist" ? { profile: sources.profileOf?.(seed.name) ?? null } : {}),
      },
    );
    if (seed.kind === "artist" && sources.library.graph != null) {
      const hopsOf = artistHopsFrom([seed.name], sources.library.graph);
      const reach = (sliders.faithfulness - 1) / 2;
      const fullReach = Math.floor(reach);
      const fraction = reach - fullReach;
      const byHop = read.radio.map((song) => ({
        song,
        hops: hopsOf(song.artists.map(magicArtistKey)),
      }));
      const within = byHop.filter(({ hops }) => hops <= fullReach);
      const edge = fraction === 0 ? [] : byHop.filter(({ hops }) => hops === fullReach + 1);
      const rankedWithin: typeof byHop = [];
      let nextEdge = 0;
      for (const [index, song] of within.entries()) {
        rankedWithin.push(song);
        if (
          fraction > 0 &&
          (index + 1) % Math.round(1 / fraction) === 0 &&
          edge[nextEdge] !== undefined
        )
          rankedWithin.push(edge[nextEdge++]!);
      }
      rankedWithin.push(...edge.slice(nextEdge));
      const farther = byHop.filter(({ hops }) => hops > fullReach + (fraction === 0 ? 0 : 1));
      ranked.push({
        ...read,
        radio: [
          ...rankedWithin,
          ...[...new Set(farther.map(({ hops }) => hops))]
            .sort((a, b) => a - b)
            .flatMap((hops) => farther.filter((song) => song.hops === hops)),
        ].map(({ song }) => song),
      });
    } else {
      ranked.push(read);
    }
  }
  return yield* discoverMixesOfRadiosSteps(ranked, {
    known: sources.known,
    library: {
      ...sources.library,
      ...(sources.profileOf === undefined ? {} : { profileOf: sources.profileOf }),
    },
    ...(avoid === undefined ? {} : { avoid }),
  });
}
