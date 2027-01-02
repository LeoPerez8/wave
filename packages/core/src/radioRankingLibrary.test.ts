/**
 * A ranking with its Library half prepared once (`radioRankingLibrary`) ranks
 * exactly as the ranking that weighs the Library itself did before #1584. The
 * oracle below is that ranking, as it stood, so every prepared and unprepared
 * ranking is checked against it on random inputs from a fixed random source.
 * Since #2603 files of another genre are left out up to Balanced and come after
 * the others: `expected` runs the oracle once without them and once on them alone.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  artistGraph,
  artistNeighbourhood,
  completeMagicRadioBatch,
  djVarietyCandidates,
  magicVarietySession,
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

/** What the oracle does with files of another genre: weigh them, leave them out, or rank only them. */
type Files = "weigh" | "leaveOut" | "only";

/** The ranking before #1584, kept as the oracle (dislikes left out: none are passed). */
const todayRanking = (
  seed: RadioRankingSeed,
  sources: TodaySources,
  options: RadioRankingOptions = {},
  files: Files = "weigh",
  /** Every track that fits, before recordings are matched: filled by "leaveOut", read by "only". */
  fits: Set<string> = new Set(),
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
    if (incompatible && step === 1 && candidate.source === "stream") return;
    const otherFile = incompatible && candidate.source === "library";
    if (!otherFile) fits.add(candidate.trackId);
    if (files === "leaveOut" ? otherFile : files === "only" && !otherFile) return;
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
    // A file one radio credits to an artist who fits isn't of another genre.
    if (files === "only" && fits.has(candidate.trackId)) continue;
    if (candidate.song === null || files === "only") {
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

/** The ranking since #2603, from the oracle: the songs that fit, then the files left out of them. */
const expected = (
  seed: RadioRankingSeed,
  sources: TodaySources,
  options: RadioRankingOptions = {},
): RankedRadioSong[] => {
  if ((options.faithfulness ?? 3) > 3) return todayRanking(seed, sources, options);
  const fits = new Set<string>();
  const fitting = todayRanking(seed, sources, options, "leaveOut", fits);
  const files = todayRanking(seed, sources, options, "only", fits);
  return [...fitting, ...files.map((file) => ({ ...file, outOfGenre: true as const }))];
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
      libraryFallback: random() < 0.3,
      exclude: new Set(library.filter(() => random() < 0.1).map((s) => s.trackId)),
    },
  };
};

/** [page] with its first few songs only, in half the draws. */
const few = <P extends RadioRankingSources["pages"][number]>(page: P, random: () => number): P => ({
  ...page,
  songs: random() < 0.5 ? page.songs : page.songs.slice(0, 2),
});

const shape = (ranked: readonly RankedRadioSong[]) =>
  ranked.map(({ trackId, source, score, radio, outOfGenre }) => ({
    trackId,
    source,
    score,
    radio,
    outOfGenre,
  }));

test("a ranking weighs the Library and the session's signals as it did before #1584", () => {
  const random = randomSource(1584);
  for (let run = 0; run < 400; run += 1) {
    const { seed, sources, options } = scenario(random);
    assert.deepEqual(
      shape(rankRadioSongs(seed, sources, options)),
      shape(expected(seed, sources, options)),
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
        shape(expected(seed, sources, fallback)),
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
    const todaySeed = expected(seed, sources, options);
    const todayLiked = expected(seed, likedSources, options);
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

/** A scenario with few songs in some runs, its session past [batches], and how the apps pick its batch. */
const batchScenario = (random: () => number, faithful: boolean) => {
  const { seed, sources: drawn, options } = scenario(random);
  const sources = { ...drawn, pages: drawn.pages.map((page) => few(page, random)) };
  const song = { id: "song:seed", title: "seed", artists: ["Seed"], durationMs: null };
  const session = {
    ...startMagicQueue(
      { kind: "track", id: "seed", title: "seed" },
      [{ trackId: "seed", artists: [magicArtistKey("Seed")], genre: null, style: null }],
      {
        id: "session",
        random,
        ytShare: random(),
        faithful,
        radio: { artists: ["Seed"], profile: null, song },
      },
    )!.session,
    batches: Math.floor(random() * 3),
  };
  const sliders = { faithfulness: options.faithfulness!, popularity: 3 as const };
  const pick = (own: readonly RankedRadioSong[], close?: readonly RankedRadioSong[]) => {
    const pools = { seed: own, liked: [] };
    const varied = magicVarietySession(session, sliders);
    const { seed: songs } = djVarietyCandidates(varied, sources.graph ?? null, pools, 10);
    const unfilled = djVarietyCandidates(varied, sources.graph ?? null, pools).seed;
    return {
      plan: magicRadioReadPlan(session, unfilled, [], false),
      trackIds: completeMagicRadioBatch(
        session,
        songs,
        [],
        close === undefined ? undefined : () => ({ seed: close, liked: [] }),
      ).trackIds,
    };
  };
  return { seed, sources, options, pick };
};

test("a faithful batch reads and picks as before files of another genre were marked", () => {
  const random = randomSource(2603);
  let filled = 0;
  for (let run = 0; run < 400; run += 1) {
    const { seed, sources, options, pick } = batchScenario(random, true);
    const at = (faithfulness: 1 | 2) => ({ ...options, popularity: 3 as const, faithfulness });
    const own = todayRanking(seed, sources, at(1), "leaveOut");
    const close = todayRanking(seed, sources, at(2));
    const now = rankRadioSongs(seed, sources, at(1));
    const nowClose = rankRadioSongs(seed, sources, at(2));
    assert.deepEqual(pick(now, nowClose), pick(own, close), `run ${run}`);
    // The desktop has no fallback.
    assert.deepEqual(pick(now), pick(own), `run ${run}, no fallback`);
    if (pick(now).trackIds.length < pick(now, nowClose).trackIds.length) filled += 1;
  }
  assert.ok(filled > 20, `only ${filled} batches filled from the fallback`);
});

test("leaving songs of another genre for last never shortens a batch", () => {
  const random = randomSource(26031);
  let last = 0;
  for (let run = 0; run < 400; run += 1) {
    const { seed, sources, options, pick } = batchScenario(random, false);
    const now = rankRadioSongs(seed, sources, options);
    const before = pick(todayRanking(seed, sources, options)).trackIds;
    const { trackIds } = pick(now);
    assert.ok(trackIds.length >= before.length, `run ${run}`);
    // Include streams the song queue reserves after ranking from the artist's genre.
    const left = trackIds.map((id) => {
      const song = now.find((candidate) => candidate.trackId === id)!;
      return (
        song.outOfGenre === true || (options.faithfulness! <= 3 && song.genreFit === "differs")
      );
    });
    const first = left.indexOf(true);
    assert.ok(first === -1 || left.slice(first).every(Boolean), `run ${run}`);
    if (first !== -1) last += 1;
  }
  assert.ok(last > 20, `only ${last} batches took a song of another genre`);
});
