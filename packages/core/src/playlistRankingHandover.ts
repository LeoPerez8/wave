/**
 * The proof of #863: playlist ranking's input as plain data, so it can cross into a second JS
 * runtime, and a fixture Library to measure that on. `kept` is what changes only with the Library
 * and can be handed over once; `ask` is what each ranking brings. Neither holds a function, a Map
 * or a Set: the genre lookup (a closure over the stored profiles) crosses as those profiles.
 */
import { artistProfilesKnown, type ArtistProfiles } from "./genreAffinity.ts";
import { catalogSeedKey } from "./candidateCatalog.ts";
import type { ArtistGraph } from "./artistGraph.ts";
import {
  playlistRecommendations,
  type PlaylistRecommendation,
  type PlaylistRecommendationFeedback,
  type PlaylistRecommendationSources,
  type PlaylistRecommendationTrack,
} from "./playlistRecommendations.ts";
import type { RadioRankingPage } from "./radioRanking.ts";

export interface PlaylistRankingKept {
  readonly library: readonly PlaylistRecommendationTrack[];
  readonly edges: readonly (readonly [string, readonly (readonly [string, number])[]])[] | null;
  readonly names: readonly (readonly [string, string])[] | null;
  readonly profiles: readonly (readonly [string, readonly (readonly [string, number])[] | null])[];
  readonly favoriteVideos: readonly string[];
}

export interface PlaylistRankingAsk {
  readonly playlist: readonly PlaylistRecommendationTrack[];
  readonly pages: readonly RadioRankingPage[];
  readonly seeds: readonly PlaylistRecommendationTrack[] | null;
  readonly feedback: readonly PlaylistRecommendationFeedback[];
  readonly exclude: readonly PlaylistRecommendationTrack[];
  readonly online: boolean | null;
  readonly ytMusicEnabled: boolean | null;
  readonly count: number;
}

/** What the other runtime rebuilds once from [PlaylistRankingKept] and keeps. */
export type PlaylistRankingOpened = Pick<
  PlaylistRecommendationSources,
  "library" | "graph" | "profileOf" | "favoriteVideos"
>;

export const playlistRankingKept = (
  sources: PlaylistRecommendationSources,
  profiles: ArtistProfiles,
): PlaylistRankingKept => ({
  library: sources.library,
  edges:
    sources.graph === null
      ? null
      : [...sources.graph.edges].map(([key, near]) => [key, [...near]] as const),
  names: sources.graph === null ? null : [...sources.graph.names],
  profiles: [...profiles].map(
    ([artist, profile]) => [artist, profile === null ? null : [...profile]] as const,
  ),
  favoriteVideos: [...(sources.favoriteVideos ?? [])],
});

export const playlistRankingAsk = (
  playlist: readonly PlaylistRecommendationTrack[],
  sources: PlaylistRecommendationSources,
  count: number,
): PlaylistRankingAsk => ({
  playlist,
  pages: sources.pages ?? [],
  seeds: sources.seeds ?? null,
  feedback: sources.feedback ?? [],
  exclude: sources.exclude ?? [],
  online: sources.online ?? null,
  ytMusicEnabled: sources.ytMusicEnabled ?? null,
  count,
});

export const openPlaylistRankingKept = (kept: PlaylistRankingKept): PlaylistRankingOpened => {
  const graph: ArtistGraph | null =
    kept.edges === null
      ? null
      : {
          edges: new Map(kept.edges.map(([key, near]) => [key, new Map(near)])),
          names: new Map(kept.names ?? []),
        };
  const profiles: ArtistProfiles = new Map(
    kept.profiles.map(([artist, profile]) => [artist, profile === null ? null : new Map(profile)]),
  );
  return {
    library: kept.library,
    graph,
    profileOf: artistProfilesKnown(profiles),
    favoriteVideos: new Set(kept.favoriteVideos),
  };
};

export const rankPlaylistAsk = (
  opened: PlaylistRankingOpened,
  ask: PlaylistRankingAsk,
): PlaylistRecommendation[] =>
  playlistRecommendations(
    ask.playlist,
    {
      ...opened,
      pages: ask.pages,
      ...(ask.seeds === null ? {} : { seeds: ask.seeds }),
      feedback: ask.feedback,
      exclude: ask.exclude,
      ...(ask.online === null ? {} : { online: ask.online }),
      ...(ask.ytMusicEnabled === null ? {} : { ytMusicEnabled: ask.ytMusicEnabled }),
    },
    ask.count,
  );

/** A ranking as one comparable string: each offer's id and exact score, in order. */
export const playlistRankingOrder = (ranked: readonly PlaylistRecommendation[]): string =>
  ranked.map(({ track, score }) => `${track.id} ${score}`).join("\n");

const GENRES = [
  "Rock",
  "Pop",
  "Hip Hop",
  "Jazz",
  "Electronic",
  "Metal",
  "R&B",
  "Country",
  "Classical",
  "Reggae",
  "Folk",
  "Blues",
];

export interface PlaylistRankingFixture {
  readonly playlist: readonly PlaylistRecommendationTrack[];
  readonly sources: PlaylistRecommendationSources;
  readonly profiles: ArtistProfiles;
}

/**
 * A made-up Library of [songs] songs, the same on every run and runtime: about one artist per ten
 * songs, one song in seven a collaboration, a playlist of a tenth of the Library (at most 300),
 * three radios of 50 songs (half in the Library, half streamed), an artist graph, 200 looked-up
 * outside artists, and some feedback, exclusions and stars.
 */
export const playlistRankingFixture = ({ songs }: { songs: number }): PlaylistRankingFixture => {
  let state = 863;
  const next = (below: number): number => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return Math.floor((state / 4_294_967_296) * below);
  };
  const artistCount = Math.max(5, Math.floor(songs / 10));
  const artist = (index: number) => `Fixture Artist ${index}`;
  const library: PlaylistRecommendationTrack[] = [];
  for (let index = 0; index < songs; index++) {
    const main = next(artistCount);
    library.push({
      id: String(index + 1),
      source: "library",
      videoId: index % 3 === 0 ? `lib-video-${index}` : "",
      title: `Fixture Song Title ${index}`,
      artists: index % 7 === 0 ? [artist(main), artist(next(artistCount))] : [artist(main)],
      album: `Fixture Album ${main}-${index % 10}`,
      albumId: null,
      durationMs: 120_000 + next(240_000),
      artworkUrl: `file:///storage/emulated/0/Android/data/dev.leoperez.wave/files/art/${index}.jpg`,
      explicit: false,
      genre: GENRES[main % GENRES.length]!,
      favorite: index % 11 === 0,
      downloaded: false,
      available: index % 40 !== 0,
    });
  }
  const playlist: PlaylistRecommendationTrack[] = [];
  const inPlaylist = Math.min(300, Math.floor(songs / 10));
  for (let index = 0; index < inPlaylist; index++) playlist.push(library[next(songs)]!);
  const seeds = playlist.slice(0, 3);
  const outside = (index: number) => `Fixture Outsider ${index}`;
  const pages: RadioRankingPage[] = seeds.map((seed, page) => ({
    id: `song:${seed.id}`,
    artists: seed.artists,
    songs: Array.from({ length: 50 }, (_, index) => {
      const known = index % 2 === 0 ? library[next(songs)]! : null;
      return {
        videoId: `radio-${page}-${index}`,
        title: known?.title ?? `Fixture Radio Song ${page}-${index}`,
        artists: known?.artists ?? [outside(next(200))],
        album: known?.album ?? null,
        albumId: null,
        durationMs: known?.durationMs ?? 200_000,
        artworkUrl: `https://lh3.googleusercontent.com/fixture-${page}-${index}=w544-h544`,
        explicit: false,
      };
    }),
  }));
  const edges = new Map<string, Map<string, number>>();
  const names = new Map<string, string>();
  const key = (name: string) => catalogSeedKey(name) ?? name;
  for (let index = 0; index < artistCount; index++) {
    names.set(key(artist(index)), artist(index));
    const near = new Map<string, number>();
    for (let edge = 0; edge < 5; edge++)
      near.set(key(artist(next(artistCount))), (1 + next(99)) / 100);
    edges.set(key(artist(index)), near);
  }
  const profiles = new Map<string, ReadonlyMap<string, number> | null>();
  for (let index = 0; index < 200; index++)
    profiles.set(
      key(outside(index)),
      index % 20 === 0
        ? null
        : new Map([
            [GENRES[index % GENRES.length]!.toLowerCase(), 0.75],
            [GENRES[(index + 1) % GENRES.length]!.toLowerCase(), 0.25],
          ]),
    );
  const favoriteVideos = new Set<string>();
  for (let index = 0; index < 50; index += 5) favoriteVideos.add(`radio-0-${index}`);
  return {
    playlist,
    profiles,
    sources: {
      library,
      pages,
      seeds,
      graph: { edges, names },
      profileOf: artistProfilesKnown(profiles),
      favoriteVideos,
      feedback: [
        { track: library[next(songs)]!, value: 1 },
        { track: library[next(songs)]!, value: -1 },
      ],
      exclude: [library[next(songs)]!],
      online: true,
      ytMusicEnabled: true,
    },
  };
};
