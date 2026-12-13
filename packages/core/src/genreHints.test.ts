/**
 * Genre hints (spec #2100, ticket #2109): a provisional classification's genres reach Magic
 * Queue and the Genre mixes at reduced weight, and never as the only reason to leave a song out.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  GENRE_HINT_WEIGHT,
  discoverMixFamiliarPool,
  genreMixSeeds,
  magicArtistKey,
  mixKnownSongs,
  magicLibrarySongs,
  magicYtSong,
  rankRadioSongs,
  songGenreWeights,
  tasteProfile,
  tasteWeight,
  type MagicSong,
  type StreamGenres,
  type TasteProfile,
  type YtAlbumSong,
} from "./index.ts";

const ARTISTS = [
  { id: 1, name: "Seed Band" },
  { id: 2, name: "Other Band" },
];

const toMagic = magicLibrarySongs(ARTISTS);

interface Fixture {
  readonly artist: number;
  readonly genre?: string;
  readonly hints?: readonly string[];
}

/** A Library of [songs], ids from 1 in order. */
const libraryOf = (songs: readonly Fixture[]) => ({
  artists: ARTISTS,
  songs: songs.map((song, at) => ({
    id: at + 1,
    title: `Song ${at + 1}`,
    artist: ARTISTS.find((artist) => artist.id === song.artist)!.name,
    artistIds: [song.artist],
    durationMs: 200_000,
    addedAt: at,
    genre: song.genre ?? null,
    ...(song.hints === undefined ? {} : { genreHints: song.hints }),
  })),
});

const times = (count: number, song: Fixture): Fixture[] =>
  Array.from({ length: count }, () => song);

describe("songGenreWeights", () => {
  test("a song's genre at full weight, else its hint at the hint weight, else nothing", () => {
    assert.deepEqual(songGenreWeights({ genre: "rock", hint: "pop" }), [
      { key: "rock", weight: 1, hint: false },
    ]);
    assert.deepEqual(songGenreWeights({ genre: null, hint: "pop" }), [
      { key: "pop", weight: GENRE_HINT_WEIGHT, hint: true },
    ]);
    assert.deepEqual(songGenreWeights({ genre: null }), []);
    assert.deepEqual(songGenreWeights({ genre: " ", hint: null }), []);
  });

  test("a Library song's hint is read only when it has no genre of its own", () => {
    const tagged = toMagic({ id: 1, artistIds: [1], genre: "Rock", genreHints: ["Pop"] });
    const hinted = toMagic({ id: 2, artistIds: [1], genre: null, genreHints: ["Pop"] });
    assert.deepEqual(
      songGenreWeights(tagged).map(({ key, hint }) => [key, hint]),
      [["rock", false]],
    );
    assert.deepEqual(
      songGenreWeights(hinted).map(({ key, hint }) => [key, hint]),
      [["pop", true]],
    );
  });
});

describe("Magic Queue reads genre hints", () => {
  test("a confirmed genre counts like today's genre, and outranks a hint", () => {
    assert.deepEqual(toMagic({ id: 1, artistIds: [1], genre: "Rock", genreHints: ["Pop"] }), {
      trackId: "1",
      artists: [magicArtistKey("Seed Band")],
      genre: "rock",
      style: null,
    });
    assert.deepEqual(toMagic({ id: 2, artistIds: [1], genre: null, genreHints: ["Pop"] }), {
      trackId: "2",
      artists: [magicArtistKey("Seed Band")],
      genre: null,
      style: null,
      hint: "pop",
    });
  });

  test("a hint counts less than a confirmed genre in the owner's taste", () => {
    const taste: TasteProfile = {
      at: 0,
      songs: new Map(),
      artists: new Map(),
      genres: new Map([["rock", 30]]),
    };
    const song = (genre: string | null, hint?: string): MagicSong => ({
      trackId: "1",
      artists: [],
      genre,
      style: null,
      ...(hint === undefined ? {} : { hint }),
    });
    const confirmed = tasteWeight(taste, song("rock"));
    const hinted = tasteWeight(taste, song(null, "rock"));
    const unknown = tasteWeight(taste, song(null));
    assert.equal(unknown, 1);
    assert.ok(hinted > unknown, `${hinted} > ${unknown}`);
    assert.ok(confirmed > hinted, `${confirmed} > ${hinted}`);
  });

  test("a song with only a hint is never excluded because of it", () => {
    const seed = { artists: ["Seed Band"], profile: new Map([["reggae", 1]]) };
    const hinted = (trackId: string, hint: string): MagicSong => ({
      trackId,
      artists: [magicArtistKey("Other Band")],
      genre: null,
      style: null,
      hint,
    });
    const ranked = rankRadioSongs(
      seed,
      { pages: [], library: [hinted("1", "metal")], profileOf: () => null },
      { faithfulness: 1, excludeIncompatible: true, libraryFallback: true },
    );
    assert.deepEqual(
      ranked.map((song) => [song.trackId, song.score]),
      [["1", 3]],
    );
  });

  test("a hint that fits the seed lifts the penalty its artist's genres would give", () => {
    const seed = { artists: ["Seed Band"], profile: new Map([["reggae", 1]]) };
    const song = (trackId: string, hint?: string): MagicSong => ({
      trackId,
      artists: [magicArtistKey("Other Band")],
      genre: null,
      style: null,
      ...(hint === undefined ? {} : { hint }),
    });
    const ranked = rankRadioSongs(
      seed,
      {
        pages: [],
        library: [song("plain"), song("fits", "reggae"), song("far", "metal")],
        profileOf: () => new Map([["metal", 1]]),
      },
      { faithfulness: 3, libraryFallback: true },
    );
    const score = (id: string) => ranked.find((entry) => entry.trackId === id)?.score;
    assert.equal(score("fits"), 3);
    assert.equal(score("plain"), -2);
    assert.equal(score("far"), -2);
  });
});

describe("Magic Queue reads streamed songs' genres and hints", () => {
  const metalArtist = () => new Map([["metal", 1]]);

  test("a stream's own genre counts as its genre, before its artist's", () => {
    assert.deepEqual(
      magicYtSong({ trackId: "yt:v1", artists: ["Other Band"] }, metalArtist, {
        genres: ["Jazz"],
        genreHints: ["Pop"],
      }),
      { trackId: "yt:v1", artists: [magicArtistKey("Other Band")], genre: "jazz", style: null },
    );
  });

  test("a stream with no genre of its own takes its hint", () => {
    assert.deepEqual(
      magicYtSong({ trackId: "yt:v1", artists: ["Other Band"] }, metalArtist, {
        genres: null,
        genreHints: ["Pop"],
      }),
      {
        trackId: "yt:v1",
        artists: [magicArtistKey("Other Band")],
        genre: null,
        style: null,
        hint: "pop",
      },
    );
  });

  test("a stream with nothing known keeps its artist's genre", () => {
    for (const known of [undefined, null, {}, { genres: [], genreHints: [] }] as const)
      assert.deepEqual(
        magicYtSong({ trackId: "yt:v1", artists: ["Other Band"] }, metalArtist, known),
        { trackId: "yt:v1", artists: [magicArtistKey("Other Band")], genre: "metal", style: null },
      );
  });

  const stream = (videoId: string): YtAlbumSong => ({
    videoId,
    title: videoId,
    artists: ["Other Band"],
    album: null,
    albumId: null,
    durationMs: 200_000,
    artworkUrl: null,
    explicit: false,
  });
  const known: Readonly<Record<string, StreamGenres>> = {
    own: { genres: ["Metal"] },
    hinted: { genreHints: ["Metal"] },
    fits: { genreHints: ["Reggae"] },
  };
  const rank = (
    profileOf: (artist: string) => Map<string, number> | null,
    options: Parameters<typeof rankRadioSongs>[2],
    taste?: TasteProfile,
  ) =>
    rankRadioSongs(
      { artists: ["Seed Band"], profile: new Map([["reggae", 1]]) },
      {
        pages: [
          {
            id: "song:seed",
            artists: ["Seed Band"],
            songs: ["own", "hinted", "fits", "plain"].map(stream),
          },
        ],
        profileOf,
        streamGenresOf: (videoId) => known[videoId],
        ...(taste === undefined ? {} : { taste }),
      },
      options,
    );

  test("a stream's own genre can leave it out of a faithful queue; a hint alone never does", () => {
    const ranked = rank(() => null, { faithfulness: 1 });
    assert.deepEqual(
      ranked.map((song) => [song.trackId, song.genre, song.hint ?? null]),
      [
        ["yt:hinted", null, "metal"],
        ["yt:fits", null, "reggae"],
        ["yt:plain", null, null],
      ],
    );
  });

  test("a stream's hint that fits the seed lifts the penalty its artist's genres would give", () => {
    const score = (options: Parameters<typeof rankRadioSongs>[2]) =>
      new Map(rank(metalArtist, options).map((song) => [song.trackId, song.score]));
    const faithful = score({ faithfulness: 1 });
    assert.deepEqual([...faithful.keys()], ["yt:fits"]);
    const balanced = score({ faithfulness: 3 });
    const at = (position: number) => 10 / (1 + position / 10);
    assert.equal(balanced.get("yt:fits"), at(2));
    assert.equal(balanced.get("yt:hinted"), at(1) - 5);
    assert.equal(balanced.get("yt:plain"), at(3) - 5);
  });

  test("a stream's hint weighs less than its own genre in the owner's taste", () => {
    const taste: TasteProfile = {
      at: 0,
      songs: new Map(),
      artists: new Map(),
      genres: new Map([["metal", 30]]),
    };
    // Faithfulness 5 gives no penalty: what is left past a song's radio position is its taste.
    const lift = new Map(
      rank(() => null, { faithfulness: 5 }, taste).map((song) => [
        song.trackId,
        song.score - 10 / (1 + song.radio!.position / 10),
      ]),
    );
    assert.equal(lift.get("yt:plain"), 0);
    assert.ok(lift.get("yt:hinted")! > 0);
    assert.ok(lift.get("yt:own")! > lift.get("yt:hinted")!);
  });

  test("a streamed play teaches the taste profile its genre, a hint at the hint weight", () => {
    const songs = new Map<string, MagicSong>([
      [
        "yt:own",
        magicYtSong({ trackId: "yt:own", artists: ["A"] }, () => null, { genres: ["Metal"] }),
      ],
      [
        "yt:hinted",
        magicYtSong({ trackId: "yt:hinted", artists: ["B"] }, () => null, { genreHints: ["Jazz"] }),
      ],
    ]);
    const profile = tasteProfile(
      {
        plays: [],
        favorites: [
          { trackId: "yt:own", changedAt: 0 },
          { trackId: "yt:hinted", changedAt: 0 },
        ],
        downloads: [],
      },
      (id) => songs.get(id),
      0,
    );
    const metal = profile.genres.get("metal")!;
    assert.ok(metal > 0);
    assert.equal(profile.genres.get("jazz"), metal * GENRE_HINT_WEIGHT);
  });
});

describe("Genre mixes read genre hints", () => {
  test("a hinted song counts less than a confirmed one toward a family's mix", () => {
    const confirmed = times(4, { artist: 1, genre: "Metal" });
    const names = (hinted: number) =>
      genreMixSeeds(
        libraryOf([...confirmed, ...times(hinted, { artist: 2, hints: ["Metal"] })]),
      ).map((seed) => seed.name);
    assert.deepEqual(names(1), []);
    assert.deepEqual(names(2), ["Metal"]);
    assert.deepEqual(
      genreMixSeeds(libraryOf(times(5, { artist: 1, genre: "Metal" }))).map((seed) => seed.name),
      ["Metal"],
    );
  });

  test("a family's mix takes the songs hinted in it", () => {
    const library = libraryOf([
      ...times(4, { artist: 1, genre: "Metal" }),
      ...times(2, { artist: 2, hints: ["Metal"] }),
      { artist: 2, hints: ["Jazz"] },
    ]);
    const [seed] = genreMixSeeds(library);
    const pool = discoverMixFamiliarPool(seed!, {
      radio: [],
      known: mixKnownSongs({
        library: library.songs,
        playedRecordingKeys: [],
        streamed: [],
        playlisted: [],
      }),
      library,
      taken: { tracks: new Set(), videos: new Set() },
      length: 20,
    });
    assert.deepEqual(
      pool.flatMap((song) => (song.source === "library" ? [song.track.id] : [])).toSorted(),
      [1, 2, 3, 4, 5, 6],
    );
  });

  test("a hint never takes a song out of the family its artist gives it", () => {
    const library = libraryOf([
      ...times(4, { artist: 1, genre: "Metal" }),
      { artist: 1, hints: ["Jazz"] },
    ]);
    assert.deepEqual(
      genreMixSeeds(library).map((seed) => seed.name),
      ["Metal"],
    );
  });
});
