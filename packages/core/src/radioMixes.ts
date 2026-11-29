/** Discover mixes rank only the songs their radios brought; familiar blending stays separate. */
import { finishSteps } from "./buildSteps.ts";
import { mixSeedArtists, type DiscoverMixSeed } from "./discoverMixes.ts";
import type { DiscoverMixRead } from "./discoverMixRadios.ts";
import { genreProfile, type GenreProfile } from "./genreAffinity.ts";
import {
  rankRadioSongsSteps,
  type RadioRankingSources,
  type RadioRankingOptions,
} from "./radioRanking.ts";
import type { YtAlbumSong } from "./ytDiscover.ts";

type MixReadSources = Pick<
  RadioRankingSources,
  "pages" | "taste" | "profileOf" | "popularityOf" | "disliked"
>;
type MixReadOptions = RadioRankingOptions & { readonly profile?: GenreProfile | null };

export const rankedDiscoverMixRead = (
  seed: DiscoverMixSeed,
  sources: MixReadSources,
  options: MixReadOptions = {},
): DiscoverMixRead<YtAlbumSong & { readonly video: boolean }> =>
  finishSteps(rankedDiscoverMixReadSteps(seed, sources, options));

/** `rankedDiscoverMixRead`, a step per song ranked, for a background slice (#1582). */
export function* rankedDiscoverMixReadSteps(
  seed: DiscoverMixSeed,
  sources: MixReadSources,
  options: MixReadOptions = {},
): Generator<void, DiscoverMixRead<YtAlbumSong & { readonly video: boolean }>> {
  const ranked = yield* rankRadioSongsSteps(
    {
      artists: mixSeedArtists(seed).map((artist) => artist.name),
      profile:
        seed.kind === "genre"
          ? genreProfile([{ genre: seed.genre ?? seed.name }])
          : (options.profile ?? null),
    },
    {
      pages: sources.pages.map((page) => ({
        ...page,
        songs: page.songs.filter((song) => !("video" in song && song.video === true)),
      })),
      ...(sources.taste === undefined ? {} : { taste: sources.taste }),
      ...(sources.profileOf === undefined ? {} : { profileOf: sources.profileOf }),
      ...(sources.popularityOf === undefined ? {} : { popularityOf: sources.popularityOf }),
      ...(sources.disliked === undefined ? {} : { disliked: sources.disliked }),
    },
    options,
  );
  return {
    seed,
    radio: ranked.flatMap((candidate) =>
      candidate.song === null ? [] : [{ ...candidate.song, video: false }],
    ),
  };
}
