/** Both apps build Discover's rows from the same ranked, ordered radio pages. */
import { finishSteps } from "./buildSteps.ts";
import { magicArtistKey } from "./magicQueue.ts";
import type { DiscoverLibrarySong, DiscoverMixSeed } from "./discoverMixes.ts";
import {
  DEFAULT_DISCOVER_MIX_LEVEL,
  type DiscoverMixLevel,
  type DiscoverMixPoolSources,
} from "./discoverMixLevels.ts";
import { artistHopsFromSteps } from "./djVariety.ts";
import type { ArtistGraph } from "./artistGraph.ts";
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
  level: DiscoverMixLevel = DEFAULT_DISCOVER_MIX_LEVEL,
) => finishSteps(rankedDiscoverMixesSteps(reads, sources, sliders, avoid, level));

export function* rankedDiscoverMixesSteps<L extends DiscoverLibrarySong>(
  reads: readonly DiscoverSeedPages[],
  sources: Pick<DiscoverMixPoolSources<L>, "known" | "library"> &
    Pick<RadioRankingSources, "taste" | "profileOf" | "popularityOf" | "disliked">,
  sliders: MixSliders,
  avoid?: ReadonlySet<string>,
  level: DiscoverMixLevel = DEFAULT_DISCOVER_MIX_LEVEL,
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
      const radio = yield* artistVarietyRadioSteps(
        read.radio,
        seed.name,
        sources.library.graph,
        sliders.faithfulness,
      );
      ranked.push({ ...read, radio });
    } else ranked.push(read);
  }
  return yield* discoverMixesOfRadiosSteps(ranked, {
    known: sources.known,
    library: {
      ...sources.library,
      ...(sources.profileOf === undefined ? {} : { profileOf: sources.profileOf }),
    },
    ...(avoid === undefined ? {} : { avoid }),
    level,
  });
}

/**
 * An Artist mix's [radio] in Artist variety's order ([faithfulness]): the
 * songs within its reach of [seed] in [graph] in their ranked order, with
 * Close and Wide's half hop interleaved (one of the next hop's songs after
 * every two nearer ones), then the songs farther out, the nearer first. A
 * step per edge of the graph walk and per song, never the whole radio in one (#1582).
 */
function* artistVarietyRadioSteps<S extends YtAlbumSong>(
  radio: readonly S[],
  seed: string,
  graph: ArtistGraph,
  faithfulness: MixSliders["faithfulness"],
): Generator<void, S[]> {
  const hopsOf = yield* artistHopsFromSteps([seed], graph);
  const reach = (faithfulness - 1) / 2;
  const fullReach = Math.floor(reach);
  const every = reach > fullReach ? Math.round(1 / (reach - fullReach)) : 0;
  const within: S[] = [];
  const edge: S[] = [];
  const farther = new Map<number, S[]>();
  for (const song of radio) {
    yield;
    const hops = hopsOf(song.artists.map(magicArtistKey));
    if (hops <= fullReach) within.push(song);
    else if (every > 0 && hops === fullReach + 1) edge.push(song);
    else {
      const bucket = farther.get(hops);
      if (bucket === undefined) farther.set(hops, [song]);
      else bucket.push(song);
    }
  }
  const order: S[] = [];
  let nextEdge = 0;
  for (const [index, song] of within.entries()) {
    yield;
    order.push(song);
    if (every > 0 && (index + 1) % every === 0 && nextEdge < edge.length)
      order.push(edge[nextEdge++]!);
  }
  order.push(...edge.slice(nextEdge));
  for (const hops of [...farther.keys()].sort((a, b) => a - b)) order.push(...farther.get(hops)!);
  return order;
}
