/** #2835: what ranks and picks reads the precise genre a song has beside its broad tag. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  GENRE_HINT_WEIGHT,
  djFirstLibrarySong,
  djGenreTile,
  genreMixSeeds,
  genreProfile,
  magicLibrarySongs,
  rankRadioSongs,
  songGenreWeights,
  songStyles,
  type BesideGenre,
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
