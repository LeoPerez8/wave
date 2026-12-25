/** #2835: what ranks and picks reads the precise genre a song has beside its broad tag. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  WIKIDATA_GENRE_SOURCE,
  classifyGenre,
  GENRE_HINT_WEIGHT,
  djFirstLibrarySong,
  djGenreTile,
  genreAffinity,
  genreMixSeeds,
  genreProfile,
  magicLibrarySongs,
  playlistRecommendations,
  rankRadioSongs,
  songGenreWeights,
  songStyles,
  type BesideGenre,
  type PlaylistRecommendationTrack,
} from "./index.ts";

const ARTISTS = [
  { id: 1, name: "Seed Band" },
  { id: 2, name: "Other Band" },
];
const toMagic = magicLibrarySongs(ARTISTS);

const confirmed: BesideGenre = { genre: "Nu Metal", confirmed: true, replacesTag: false };
const probable: BesideGenre = { ...confirmed, confirmed: false };
const replacing: BesideGenre = { ...confirmed, replacesTag: true };

const tagged = (id: number, besideGenre?: BesideGenre, genre = "Rock") => ({
  id,
  artistIds: [2],
  genre,
  ...(besideGenre === undefined ? {} : { besideGenre }),
});

/** The songs a faithful queue seeded with [family] ranks, and whether each is of another genre. */
const faithful = (family: string) =>
  rankRadioSongs(
    { artists: ["Seed Band"], profile: new Map([[family, 1]]) },
    {
      pages: [],
      library: [tagged(1), tagged(2, confirmed), tagged(3, probable)].map(toMagic),
    },
    { faithfulness: 1, libraryFallback: true },
  )
    .map((song) => [song.trackId, song.outOfGenre === true] as const)
    .toSorted(([a], [b]) => Number(a) - Number(b));

describe("a precise genre beside a broad tag", () => {
  test("a confirmed one is the song's own genre and style", () => {
    const song = toMagic(tagged(1, confirmed));
    const own = toMagic(tagged(1, undefined, "Nu Metal"));
    assert.deepEqual(song, { ...own, beside: "confirmed" });
    assert.deepEqual(songGenreWeights(song), [{ key: "metal", weight: 1, hint: false }]);
  });

  test("a probable one is a hint beside the tag, at the hint weight", () => {
    const song = toMagic(tagged(1, probable));
    assert.deepEqual(song, { ...toMagic(tagged(1)), hint: "metal", beside: "probable" });
    assert.deepEqual(songGenreWeights(song), [
      { key: "rock", weight: 1, hint: false },
      { key: "metal", weight: GENRE_HINT_WEIGHT, hint: true },
    ]);
  });

  test("a probable one of the tag's own family adds nothing", () => {
    const grunge: BesideGenre = { ...probable, genre: "Grunge" };
    assert.deepEqual(toMagic(tagged(1, grunge)), toMagic(tagged(1)));
  });

  test("a faithful queue takes both by it, and a probable one stays in the tag's queue too", () => {
    assert.deepEqual(faithful("metal"), [
      ["1", true],
      ["2", false],
      ["3", false],
    ]);
    assert.deepEqual(faithful("rock"), [
      ["1", false],
      ["2", true],
      ["3", false],
    ]);
  });

  test("a confirmed one counts beside the tag, or in place of a wrong one", () => {
    const profile = (beside: BesideGenre) => Object.fromEntries(genreProfile([tagged(1, beside)])!);
    assert.deepEqual(profile(confirmed), { metal: 0.5, rock: 0.5 });
    assert.deepEqual(profile(replacing), { metal: 1 });
    assert.deepEqual(profile(probable), { rock: 1 });
    const wrong = "Melodic Death Metal";
    const right: BesideGenre = { ...replacing, genre: "Synthpop" };
    assert.equal(toMagic(tagged(1, right, wrong)).genre, "pop");
    assert.deepEqual(songStyles(tagged(1, right, wrong)), songStyles({ genre: "Synthpop" }));
  });

  test("the Genre mixes count a confirmed one fully and a probable one at the hint weight", () => {
    const mixes = (count: number, beside: BesideGenre) =>
      genreMixSeeds({
        artists: ARTISTS,
        songs: Array.from({ length: count }, (_, at) => ({
          ...tagged(at + 1, beside),
          title: `Song ${at + 1}`,
          artist: "Other Band",
          durationMs: 200_000,
          addedAt: at,
        })),
      })
        .map((seed) => seed.name)
        .toSorted();
    assert.deepEqual(mixes(5, replacing), ["Metal"]);
    assert.deepEqual(mixes(5, probable), ["Rock"]);
    assert.deepEqual(mixes(10, probable), ["Metal", "Rock"]);
  });

  test("DJ's first song for a family can be one confirmed in it", () => {
    const first = (beside: BesideGenre) =>
      djFirstLibrarySong(
        [djGenreTile("Metal")!],
        [
          {
            id: 1,
            path: "/song",
            albumId: 1,
            artistIds: [2],
            artistNames: ["Other Band"],
            genre: "Rock",
            besideGenre: beside,
          },
        ],
      )?.id ?? null;
    assert.equal(first(confirmed), 1);
    assert.equal(first(probable), null);
  });
});

describe("a Brazilian funk genre beside an ambiguous funk tag", () => {
  const funk: BesideGenre = { genre: "Funk Carioca", confirmed: false, replacesTag: false };
  const profile = (genre: string, beside?: BesideGenre) =>
    Object.fromEntries(genreProfile([tagged(1, beside, genre)])!);
  const rb = genreProfile([{ genre: "R&B" }])!;

  test("probable or confirmed, it makes the tag Brazilian funk and never R&B", () => {
    for (const genre of ["Soul & Funk", "Funk"])
      for (const beside of [funk, { ...funk, confirmed: true }]) {
        assert.deepEqual(profile(genre, beside), { brazilianfunk: 1 });
        assert.equal(genreAffinity(genreProfile([tagged(1, beside, genre)])!, rb), 0);
      }
    assert.deepEqual(profile("Soul & Funk; Pop", funk), { brazilianfunk: 0.5, pop: 0.5 });
  });

  test("without it, the tag stays R&B", () => {
    for (const beside of [undefined, { ...funk, genre: "Neo Soul" }, probable])
      assert.deepEqual(profile("Soul & Funk", beside), { rb: 1 });
  });

  test("a pop song's Funk style from Wikidata is American funk, never Brazilian", () => {
    const { beside } = classifyGenre({
      recording: { title: "Glass Elevator", credit: "Velvet Motel", album: null, durationMs: 1 },
      fileTag: ["Pop"],
      lastFm: { label: null, others: ["Funk", "Funk"] },
      answers: [
        {
          source: "wikidata",
          version: WIKIDATA_GENRE_SOURCE.version,
          checkedAt: 1,
          finding: { known: true, genres: ["pop music", "funk"], songs: [] },
        },
      ],
    });
    assert.equal(beside?.genre, "Funk");
    const song = tagged(1, { ...beside, replacesTag: false }, "Pop");
    assert.deepEqual(songGenreWeights(toMagic(song)), [
      { key: "pop", weight: 1, hint: false },
      { key: "rb", weight: GENRE_HINT_WEIGHT, hint: true },
    ]);
    const sure = { ...beside, confirmed: true, replacesTag: false };
    assert.ok(!("brazilianfunk" in profile("Pop", sure)));
  });

  test("an MC's Soul & Funk song beside Brazilian Funk never counts as American funk", () => {
    const beside = { ...funk, genre: "Brazilian Funk" };
    for (const confirmed of [false, true]) {
      const song = { ...tagged(1, { ...beside, confirmed }, "Soul & Funk"), artist: "MC Farolzin" };
      assert.deepEqual(songGenreWeights(toMagic(song)), [
        { key: "brazilianfunk", weight: 1, hint: false },
      ]);
      assert.equal(genreAffinity(genreProfile([song])!, genreProfile([{ genre: "Funk" }])!), 0);
    }
  });

  test("a probable one beside any other tag stays a hint at half weight", () => {
    for (const [genre, key] of [
      ["R&B", "rb"],
      ["Soul", "rb"],
      ["Pop", "pop"],
    ] as const) {
      assert.deepEqual(profile(genre, funk), { [key]: 1 });
      assert.deepEqual(songGenreWeights(toMagic(tagged(1, funk, genre))), [
        { key, weight: 1, hint: false },
        { key: "brazilianfunk", weight: GENRE_HINT_WEIGHT, hint: true },
      ]);
    }
  });

  test("Magic Queue weighs the song as Brazilian funk alone and logs the probable genre", () => {
    const song = toMagic(tagged(1, funk, "Soul & Funk"));
    assert.equal(song.beside, "probable");
    assert.deepEqual(songGenreWeights(song), [{ key: "brazilianfunk", weight: 1, hint: false }]);
  });

  test("the Genre mixes count the song in Brazilian funk alone", () => {
    const seeds = genreMixSeeds({
      artists: ARTISTS,
      songs: Array.from({ length: 10 }, (_, at) => ({
        ...tagged(at + 1, funk, "Soul & Funk"),
        title: `Song ${at + 1}`,
        artist: "Other Band",
        durationMs: 200_000,
        addedAt: at,
      })),
    });
    assert.deepEqual(
      seeds.map((seed) => seed.name),
      ["Brazilian Funk"],
    );
  });

  test("a playlist's recommendations no longer score R&B as its genre", () => {
    const song = (id: string, artist: string, genre: string, besideGenre?: BesideGenre) =>
      ({
        id,
        source: "library",
        videoId: "",
        title: id,
        artists: [artist],
        album: null,
        albumId: null,
        durationMs: 180_000,
        artworkUrl: null,
        explicit: false,
        genre,
        ...(besideGenre === undefined ? {} : { besideGenre }),
      }) satisfies PlaylistRecommendationTrack;
    const page = (id: string, artist: string) => ({
      videoId: id,
      title: id,
      artists: [artist],
      album: null,
      albumId: null,
      durationMs: 180_000,
      artworkUrl: null,
      explicit: false,
    });
    const first = (beside?: BesideGenre) =>
      playlistRecommendations([song("seed one", "Seed Band", "Soul & Funk", beside)], {
        library: [
          song("slow song", "Slow Singer", "R&B"),
          song("baile song", "Baile Singer", "Baile Funk"),
        ],
        graph: null,
        pages: [
          {
            id: "radio",
            artists: ["Seed Band"],
            songs: [page("slow song", "Slow Singer"), page("baile song", "Baile Singer")],
          },
        ],
      })[0]?.track.id;
    assert.equal(first(funk), "baile song");
    assert.equal(first(), "slow song");
  });
});
