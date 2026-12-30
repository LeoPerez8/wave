import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  catalogueOf,
  familyBarParts,
  genreFamilyList,
  genreListRows,
  sortKey,
  type BrowseSort,
  type ListedGenre,
} from "./index.ts";

const en = catalogueOf("en");
const pt = catalogueOf("pt-BR");
const BY_NAME: BrowseSort = { key: "name", descending: false };
const MOST_SONGS: BrowseSort = { key: "songCount", descending: true };

interface Stored {
  readonly id: number;
  readonly name: string;
  readonly sort: string;
  readonly trackCount: number;
  readonly shared?: readonly { readonly genreId: number; readonly trackCount: number }[];
}

/** Genres by name and count, with ids from 1; [shared] says how many songs two of them have in common. */
const genres = (
  counts: readonly (readonly [string, number])[],
  shared: readonly (readonly [string, string, number])[] = [],
): readonly Stored[] => {
  const idOf = (name: string) => counts.findIndex(([of]) => of === name) + 1;
  return counts.map(([name, trackCount]) => {
    const pairs = shared
      .filter(([one]) => one === name)
      .map(([, other, songs]) => ({ genreId: idOf(other), trackCount: songs }));
    return {
      id: idOf(name),
      name,
      sort: sortKey(name),
      trackCount,
      ...(pairs.length === 0 ? {} : { shared: pairs }),
    };
  });
};

/** Each family as `Name count: genre, genre`. */
const families = (stored: readonly Stored[], strings = en, sort = BY_NAME) =>
  genreFamilyList(stored, strings, sort).families.map(
    ({ name, trackCount, genres: held }) =>
      `${name} ${trackCount}: ${held.map((genre) => genre.name).join(", ")}`,
  );

describe("genre families in the Library", () => {
  test("gather the genres that sound alike, those with the most songs first", () => {
    const stored = genres([
      ["Grunge", 29],
      ["Metalcore", 61],
      ["Nu Metal", 84],
      ["Rock", 121],
    ]);
    assert.deepEqual(families(stored), [
      "Metal 145: Nu Metal, Metalcore",
      "Rock 150: Rock, Grunge",
    ]);
  });

  test("count a song in two of their genres once, and one in two families in each", () => {
    const stored = genres(
      [
        ["Alternative Rock", 10],
        ["Nu Metal", 6],
        ["Rock", 20],
      ],
      [
        ["Alternative Rock", "Rock", 4],
        ["Nu Metal", "Rock", 5],
      ],
    );
    assert.deepEqual(families(stored), ["Metal 6: Nu Metal", "Rock 26: Rock, Alternative Rock"]);
  });

  test("keep the two funks apart, and Soul & Funk out of both", () => {
    const stored = genres([
      ["Funk", 11],
      ["Funk Carioca", 64],
      ["R&B", 21],
      ["Soul", 26],
      ["Soul & Funk", 7],
    ]);
    assert.deepEqual(families(stored, pt), [
      "Funk Brasileiro 64: Funk Carioca",
      "R&B 58: Soul, R&B, Funk",
      "Soul & Funk 7: Soul & Funk",
    ]);
  });

  test("keep Alternative out of Rock, but not the rock styles named after it", () => {
    const stored = genres([
      ["Alternative", 416],
      ["Alternative Rock", 40],
      ["Alternativo", 5],
      ["Rock", 327],
      ["Rock/Alternative", 3],
    ]);
    assert.deepEqual(families(stored), [
      "Alternative 424: Alternative, Alternativo, Rock/Alternative",
      "Rock 370: Rock, Alternative Rock, Rock/Alternative",
    ]);
    assert.deepEqual(families(genres([["Alternativo", 416]]), pt), [
      "Alternativo 416: Alternativo",
    ]);
  });

  test("take soul and funk under one name as Soul & Funk, whichever comes first", () => {
    const stored = genres([
      ["Funk / Soul", 4],
      ["Funk and Soul", 2],
      ["R&B", 21],
      ["Soul & Funk", 7],
    ]);
    assert.deepEqual(families(stored), [
      "R&B 21: R&B",
      "Soul & Funk 13: Soul & Funk, Funk / Soul, Funk and Soul",
    ]);
    assert.deepEqual(families(genres([["Funk / Soul", 4]])), ["Soul & Funk 4: Funk / Soul"]);
  });

  test("leave no genre out: one in no family is its own", () => {
    const stored = genres([
      ["???", 1],
      ["Infantil/Kids", 2],
      ["Rap/Funk Brasileiro", 3],
      ["Shoegaze", 4],
      ["日本語", 5],
    ]);
    assert.deepEqual(
      families(stored).sort(),
      ["???", "Infantil/Kids", "Rap/Funk Brasileiro", "Shoegaze", "日本語"]
        .map((name, at) => `${name} ${at + 1}: ${name}`)
        .sort(),
    );
  });

  test("put a tag that joins two families in both", () => {
    const stored = genres([
      ["Pop", 9],
      ["Rock/Pop", 3],
    ]);
    assert.deepEqual(families(stored), ["Pop 12: Pop, Rock/Pop", "Rock 3: Rock/Pop"]);
  });

  test("name noise apart from a listener's own Noise tag", () => {
    const stored = genres([
      ["Noise", 2],
      ["Sleep Noise", 6],
    ]);
    assert.deepEqual(families(stored, pt), ["Noise 2: Noise", "Ruído 6: Ruído"]);
    assert.deepEqual(families(stored), ["Noise 2: Noise", "Noise 6: Noise"]);
  });

  test("go by most songs too, and so does the full list", () => {
    const stored = genres([
      ["Bossa Nova", 12],
      ["Grunge", 29],
      ["Pagode", 22],
    ]);
    const list = genreFamilyList(stored, en, MOST_SONGS);
    assert.deepEqual(
      list.families.map((family) => family.trackCount),
      [29, 22, 12],
    );
    assert.deepEqual(
      list.genres.map((genre) => genre.trackCount),
      [29, 22, 12],
    );
  });
});

describe("what a row says under its name", () => {
  const list = genreFamilyList(
    genres([
      ["Bossa Nova", 12],
      ["Funk", 11],
      ["Hip Hop", 5],
      ["MPB", 74],
      ["Rock/Pop", 3],
      ["Trap", 71],
    ]),
    en,
    BY_NAME,
  );

  test("a genre its families, unless it has the family's name", () => {
    assert.deepEqual(
      list.genres.map((genre) => [genre.name, genre.line]),
      [
        ["Bossa Nova", "Jazz"],
        ["Funk", "R&B"],
        ["Hip Hop", null],
        ["MPB", null],
        ["Rock/Pop", "Rock, Pop"],
        ["Trap", "Hip-Hop"],
      ],
    );
  });

  test("a family its genres, unless the only one has its name", () => {
    assert.deepEqual(
      list.families.map((family) => [family.name, family.line]),
      [
        ["Hip-Hop", "Trap, Hip Hop"],
        ["Jazz", "Bossa Nova"],
        ["MPB", null],
        ["Pop", "Rock/Pop"],
        ["R&B", "Funk"],
        ["Rock", "Rock/Pop"],
      ],
    );
  });
});

describe("the list's rows", () => {
  const list = genreFamilyList(
    genres([
      ["Bossa Nova", 12],
      ["Metalcore", 61],
      ["MPB", 74],
      ["Nu Metal", 84],
    ]),
    en,
    BY_NAME,
  );
  const rows = (
    entries: Parameters<typeof genreListRows<ListedGenre<Stored>>>[1],
    open: string[],
  ) =>
    genreListRows(list, entries, new Set(open)).map((row) =>
      row.kind === "genre"
        ? row.genre.name
        : row.kind === "family"
          ? `${row.family.name}${row.open === null ? "" : row.open ? " v" : " >"}`
          : row.kind === "play"
            ? "Play"
            : `- ${row.genre.name}${row.last ? "." : ""}`,
    );
  const metal = list.families.find((family) => family.name === "Metal")!.key;

  test("a family unfolds where it is into Play and its genres; one of one genre has nothing to unfold", () => {
    assert.deepEqual(rows(list.familyEntries, []), ["Jazz", "Metal >", "MPB"]);
    assert.deepEqual(rows(list.familyEntries, [metal]), [
      "Jazz",
      "Metal v",
      "Play",
      "- Nu Metal",
      "- Metalcore.",
      "MPB",
    ]);
    const { key: jazz } = list.families[0]!;
    assert.deepEqual(rows(list.familyEntries, [jazz]), ["Jazz", "Metal >", "MPB"]);
  });

  test("every genre is a row of its own in the full list", () => {
    assert.deepEqual(rows(list.genreEntries, [metal]), [
      "Bossa Nova",
      "Metalcore",
      "MPB",
      "Nu Metal",
    ]);
  });

  test("Find looks through every family and genre, a genre that is its family's row once", () => {
    assert.deepEqual(rows(list.findEntries, []), [
      "Jazz",
      "Metal >",
      "MPB",
      "Bossa Nova",
      "Metalcore",
      "Nu Metal",
    ]);
  });

  test("name what they hold, a family only while closed, on a scale that Find keeps", () => {
    const shown = (entries: typeof list.findEntries) =>
      genreListRows(list, entries, new Set([metal])).map((row) =>
        row.kind === "play" ? "Play" : [row.line, Math.round(row.share * 100)],
      );
    const all = [["Bossa Nova", 8], [null, 100], "Play", [null, 100], [null, 73], [null, 51]];
    assert.deepEqual(shown(list.familyEntries), all);
    assert.deepEqual(shown(list.familyEntries.slice(0, 1)), all.slice(0, 1));
    assert.deepEqual(shown(list.genreEntries), [
      ["Jazz", 14],
      ["Metal", 73],
      [null, 88],
      ["Metal", 100],
    ]);
  });

  test("no two rows share a key, a genre of two open families included", () => {
    const joined = genreFamilyList(
      genres([
        ["Pop", 9],
        ["Rock", 8],
        ["Rock/Pop", 3],
      ]),
      en,
      BY_NAME,
    );
    const open = new Set(joined.families.map((family) => family.key));
    const keys = genreListRows(joined, joined.findEntries, open).map((row) => row.key);
    assert.equal(new Set(keys).size, keys.length);
  });
});

describe("a family's bar", () => {
  const parts = (counts: number[]) =>
    familyBarParts(counts.map((trackCount) => ({ trackCount }))).map(({ songs, shade }) => [
      songs,
      Math.round(shade * 100),
    ]);

  test("is split by genre, each a lighter shade", () => {
    assert.deepEqual(parts([71, 52, 28]), [
      [71, 100],
      [52, 77],
      [28, 54],
    ]);
    assert.deepEqual(parts([12]), [[12, 100]]);
  });

  test("has a last shade that never fades out, for every genre after the third", () => {
    assert.deepEqual(parts([9, 8, 7, 6, 5, 4]), [
      [9, 100],
      [8, 77],
      [7, 54],
      [15, 31],
    ]);
  });
});
