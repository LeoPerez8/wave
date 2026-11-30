/**
 * A ranking with its Library half prepared once (`radioRankingLibrary`) ranks
 * exactly as the ranking that weighs the Library itself did before #1584. The
 * oracle below is that ranking, as it stood, so every prepared and unprepared
 * ranking is checked against it on random inputs from a fixed random source.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  artistGraph,
  artistNeighbourhood,
  completeMagicRadioBatch,
  magicRadioReadPlan,
  startMagicQueue,
  genreAffinity,
  GENRE_AFFINITY_THRESHOLD,
  magicArtistKey,
  magicYtSong,
  popularityLean,
  radioRankingLibrary,
  rankRadioSongs,
  recordingMatches,
  recordingMatchTitle,
  tasteWeight,
  ytTrackId,
  type ArtistGraph,
  type GenreProfile,
  type MagicSignal,
  type MagicSong,
  type MixSliderStep,
  type RadioRankingOptions,
  type RadioRankingSeed,
  type RadioRankingSources,
  type RankedRadioSong,
  type TasteProfile,
  type YtAlbumSong,
} from "./index.ts";

/** The ranking before #1584, kept as the oracle (dislikes left out: none are passed). */
const todayRanking = (
  seed: RadioRankingSeed,
  sources: TodaySources,
  options: RadioRankingOptions = {},
): RankedRadioSong[] => {
  const ranked = new Map<string, RankedRadioSong>();
  const profileOf = sources.profileOf ?? (() => null);
  const lean = popularityLean(options.popularity);
  const excluded = new Set(options.exclude);
  for (const signal of sources.signals ?? [])
    if (signal.kind === "removed") excluded.add(signal.song.trackId);
  const add = (candidate: RankedRadioSong): void => {
    if (
      excluded.has(candidate.trackId) ||
      (candidate.song !== null && excluded.has(ytTrackId(candidate.song.videoId)))
    )
      return;
    const profiles =
      candidate.source === "library" && candidate.genre !== null
        ? [new Map([[candidate.genre, 1]])]
        : (candidate.song?.artists ?? candidate.artists).flatMap((artist) => {
            const profile = profileOf(artist);
            return profile == null || profile.size === 0 ? [] : [profile];
          });
    const incompatible =
      seed.profile != null &&
      seed.profile.size > 0 &&
      profiles.length > 0 &&
      Math.max(...profiles.map((profile) => genreAffinity(seed.profile!, profile))) <
        GENRE_AFFINITY_THRESHOLD;
    const step = options.faithfulness ?? 3;
    if (
      incompatible &&
      step === 1 &&
      (candidate.source === "stream" || options.excludeIncompatible)
    )
      return;
    const penalty = incompatible ? { 1: 8, 2: 8, 3: 5, 4: 2, 5: 0 }[step] : 0;
    let session = 0;
    for (const signal of sources.signals ?? []) {
      const same = signal.song.trackId === candidate.trackId;
      const artist = signal.song.artists.some((name) => candidate.artists.includes(name));
      if (!same && !artist) continue;
      session += { skip: -3, removed: -3, favorite: 3, download: 2, playedThrough: 1, added: 1 }[
        signal.kind
      ];
    }
    const taste = sources.taste == null ? 0 : Math.log2(tasteWeight(sources.taste, candidate)) / 2;
    const popularity =
      lean === 0 || candidate.song === null
        ? 0
        : (sources.popularityOf?.(candidate.song.videoId) ?? 0);
    candidate = {
      ...candidate,
      score:
        candidate.score -
        penalty +
        Math.max(-4, Math.min(4, session)) +
        taste +
        (lean * popularity) / 2,
    };
    const previous = ranked.get(candidate.trackId);
    if (previous === undefined || candidate.score > previous.score)
      ranked.set(candidate.trackId, candidate);
  };
  for (const page of sources.pages)
    for (const [position, song] of page.songs.entries()) {
      const local = sources.inLibrary?.(song) ?? null;
      if (local !== null && excluded.has(ytTrackId(song.videoId))) excluded.add(local.trackId);
      add({
        ...(local ??
          magicYtSong({ trackId: ytTrackId(song.videoId), artists: song.artists }, profileOf)),
        source: local === null ? "stream" : "library",
        song,
        radio: { id: page.id, position },
        score: 10 / (1 + position / 10),
      });
    }
  const close = new Set(seed.artists.map(magicArtistKey));
  if (sources.graph != null)
    for (const artist of artistNeighbourhood(sources.graph, seed.artists))
      close.add(magicArtistKey(artist.name));
  for (const song of sources.library ?? []) {
    const near = song.artists.some((artist) => close.has(artist));
    if ((near || options.libraryFallback) && !ranked.has(song.trackId))
      add({ ...song, source: "library", song: null, radio: null, score: near ? 5 : 3 });
  }
  const sorted = [...ranked.values()].sort((a, b) => b.score - a.score);
  const recordings = new Map<string, YtAlbumSong[]>();
  const kept: RankedRadioSong[] = [];
  for (const candidate of sorted) {
    if (candidate.song === null) {
      kept.push(candidate);
      continue;
    }
    const song = candidate.song;
    const title = recordingMatchTitle(song.title);
    const previous = recordings.get(title) ?? [];
    if (
      previous.some((other) =>
        recordingMatches(
          {
            title: other.title,
            artist: other.artists.join(", "),
            durationMs: other.durationMs ?? 0,
          },
          song,
        ),
      )
    )
      continue;
    previous.push(song);
    recordings.set(title, previous);
    kept.push(candidate);
  }
  return kept;
};

/** A fixed random source (mulberry32), so every run draws the same inputs. */
const randomSource = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const ARTISTS = ["Seed", "Near", "Far", "Other", "Elsewhere", "Second", "Third", "Fourth"];
const GENRES = ["rock", "metal", "reggae", "pop", null] as const;
const KINDS = ["skip", "removed", "favorite", "download", "playedThrough", "added"] as const;
const STEPS: readonly MixSliderStep[] = [1, 2, 3, 4, 5];

/** A ranking's sources as before #1584: the Library as songs, never prepared. */
type TodaySources = RadioRankingSources & { readonly library: readonly MagicSong[] };

interface Scenario {
  readonly seed: RadioRankingSeed;
  readonly sources: TodaySources;
  readonly options: RadioRankingOptions;
}

const scenario = (random: () => number): Scenario => {
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)]!;
  const artistsOf = (): string[] => [
    ...new Set(Array.from({ length: 1 + Math.floor(random() * 2) }, () => pick(ARTISTS))),
  ];
  const profiles = new Map<string, GenreProfile>(
    ARTISTS.flatMap((name) => {
      const genre = pick(GENRES);
      return genre === null ? [] : [[name, new Map([[genre, 1]])] as const];
    }),
  );
  const profileOf = (name: string): GenreProfile | null => profiles.get(name) ?? null;
  const song = (videoId: string): YtAlbumSong => ({
    videoId,
    title: random() < 0.15 ? "Same title" : videoId,
    artists: artistsOf(),
    album: null,
    albumId: null,
    durationMs: 180000 + Math.floor(random() * 3) * 1000,
    artworkUrl: null,
    explicit: false,
  });
  const library: MagicSong[] = Array.from({ length: 30 }, (_, index) => ({
    trackId: String(index),
    artists: artistsOf().map(magicArtistKey),
    genre: pick(GENRES),
    style: null,
  }));
  const pages = Array.from({ length: 1 + Math.floor(random() * 2) }, (_, index) => ({
    id: `song:${index}`,
    artists: artistsOf(),
    songs: Array.from({ length: 12 }, (_, at) => song(`v${Math.floor(random() * 40)}-${at % 3}`)),
  }));
  const local = new Map(
    pages
      .flatMap((page) => page.songs)
      .filter(() => random() < 0.2)
      .map((radioSong) => [radioSong.videoId, pick(library)] as const),
  );
  const signals: MagicSignal[] = Array.from({ length: Math.floor(random() * 6) }, () => ({
    kind: pick(KINDS),
    song:
      random() < 0.5
        ? pick(library)
        : magicYtSong(
            { trackId: `yt:v${Math.floor(random() * 40)}-0`, artists: artistsOf() },
            profileOf,
          ),
  }));
  const taste: TasteProfile | null =
    random() < 0.5
      ? null
      : {
          at: 0,
          songs: new Map(library.slice(0, 5).map((s) => [s.trackId, random() * 3] as const)),
          artists: new Map(ARTISTS.map((name) => [magicArtistKey(name), random() * 2] as const)),
          genres: new Map([["rock", random()]]),
        };
  const graph: ArtistGraph | null =
    random() < 0.3
      ? null
      : artistGraph({
          catalog: [],
          plays: [],
          pages: [
            { name: "Seed", similar: [{ name: "Near", browseId: "n", audience: null }] },
            { name: "Near", similar: [{ name: "Far", browseId: "f", audience: null }] },
          ],
        });
  const seedGenre = pick(GENRES);
  return {
    seed: {
      artists: random() < 0.7 ? ["Seed"] : ["Seed", "Second"],
      profile: seedGenre === null ? null : new Map([[seedGenre, 1]]),
    },
    sources: {
      pages,
      graph,
      taste,
      profileOf,
      signals,
      library,
      inLibrary: (radioSong) => local.get(radioSong.videoId) ?? null,
      popularityOf: (videoId) => (videoId.length % 4) / 4,
    },
    options: {
      faithfulness: pick(STEPS),
      popularity: pick(STEPS),
      excludeIncompatible: random() < 0.5,
      libraryFallback: random() < 0.3,
      exclude: new Set(library.filter(() => random() < 0.1).map((s) => s.trackId)),
    },
  };
};

const shape = (ranked: readonly RankedRadioSong[]) =>
  ranked.map(({ trackId, source, score, radio }) => ({ trackId, source, score, radio }));

test("a ranking weighs the Library and the session's signals as it did before #1584", () => {
  const random = randomSource(1584);
  for (let run = 0; run < 400; run += 1) {
    const { seed, sources, options } = scenario(random);
    assert.deepEqual(
      shape(rankRadioSongs(seed, sources, options)),
      shape(todayRanking(seed, sources, options)),
      `run ${run}`,
    );
  }
});

test("a Library half prepared once ranks every option set as an unprepared ranking", () => {
  const random = randomSource(77);
  for (let run = 0; run < 200; run += 1) {
    const { seed, sources, options } = scenario(random);
    const prepared = radioRankingLibrary(seed, sources);
    // One preparation serves rankings at other options, as a faithful session's do.
    for (const fallback of [options, { ...options, faithfulness: 2 as const }, {}])
      assert.deepEqual(
        shape(rankRadioSongs(seed, { ...sources, library: prepared }, fallback)),
        shape(todayRanking(seed, sources, fallback)),
        `run ${run}`,
      );
  }
});

test("a ranking without Library songs never walks the graph", () => {
  let walked = 0;
  const graph = artistGraph({
    catalog: [],
    plays: [],
    pages: [{ name: "Seed", similar: [{ name: "Near", browseId: "n", audience: null }] }],
  });
  const counting = new Proxy(graph, {
    get: (target, key, receiver) => {
      walked += 1;
      return Reflect.get(target, key, receiver);
    },
  });
  rankRadioSongs({ artists: ["Seed"] }, { pages: [], graph: counting, library: [] });
  assert.equal(walked, 0);
});

test("a batch plans its radio reads and completes as before #1584 for the same inputs and random source", () => {
  const random = randomSource(1577);
  for (let run = 0; run < 100; run += 1) {
    const { seed, sources, options } = scenario(random);
    const liked = scenario(random).sources.pages.map((page) => ({
      ...page,
      id: `liked:${page.id}`,
    }));
    const session = startMagicQueue(
      { kind: "track", id: "seed", title: "seed" },
      [{ trackId: "seed", artists: [magicArtistKey("Seed")], genre: null, style: null }],
      { id: `session-${run}`, random, ytShare: random() },
    )!.session;
    const at = { ...session, batches: Math.floor(random() * 3) };
    // Today: every ranking weighs the Library itself. Now: one Library half for the batch.
    const prepared = radioRankingLibrary(seed, sources);
    const likedSources = { ...sources, pages: liked, library: [] };
    const todaySeed = todayRanking(seed, sources, options);
    const todayLiked = todayRanking(seed, likedSources, options);
    const nowSeed = rankRadioSongs(seed, { ...sources, library: prepared }, options);
    const nowLiked = rankRadioSongs(seed, likedSources, options);
    assert.deepEqual(
      magicRadioReadPlan(at, nowSeed, nowLiked, true),
      magicRadioReadPlan(at, todaySeed, todayLiked, true),
      `run ${run}`,
    );
    const batch = (a: readonly RankedRadioSong[], b: readonly RankedRadioSong[]) => {
      const { trackIds, songs } = completeMagicRadioBatch(at, a, b);
      return { trackIds, scores: songs.map((song) => song.score) };
    };
    assert.deepEqual(batch(nowSeed, nowLiked), batch(todaySeed, todayLiked), `run ${run}`);
  }
});
