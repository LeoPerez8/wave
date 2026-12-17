import assert from "node:assert/strict";
import { test } from "node:test";

import {
  GENRE_SORTS,
  genreSortHasSpine,
  readGenreSort,
  sortGenres,
  sortLabelFor,
  writeGenreSort,
} from "./index.ts";

const genre = (name: string, trackCount: number) => ({
  name,
  sort: name.toLowerCase(),
  trackCount,
});
const genres = [
  genre("Jazz", 40),
  genre("Blues", 12),
  genre("Rock", 602),
  genre("Alternative", 40),
];
const names = (list: readonly { name: string }[]) => list.map(({ name }) => name);

test("Genres offer Name, A to Z, then Most songs, by name until you choose", () => {
  assert.deepEqual(GENRE_SORTS, [
    { key: "name", descending: false },
    { key: "songCount", descending: true },
  ]);
  assert.deepEqual(readGenreSort(null), GENRE_SORTS[0]);
});

test("by name, genres keep their sort keys' order", () => {
  assert.deepEqual(names(sortGenres(genres, GENRE_SORTS[0]!)), [
    "Alternative",
    "Blues",
    "Jazz",
    "Rock",
  ]);
});

test("by most songs, the largest genre leads and equal ones fall back to name order", () => {
  assert.deepEqual(names(sortGenres(genres, GENRE_SORTS[1]!)), [
    "Rock",
    "Alternative",
    "Jazz",
    "Blues",
  ]);
});

test("a chosen sort survives a restart; anything else read back is the default", () => {
  for (const sort of GENRE_SORTS) assert.deepEqual(readGenreSort(writeGenreSort(sort)), sort);
  assert.deepEqual(readGenreSort('{"key":"title","descending":false}'), GENRE_SORTS[0]);
  assert.deepEqual(readGenreSort("not json"), GENRE_SORTS[0]);
});

test("only the name order has an A–Z spine", () => {
  assert.equal(genreSortHasSpine(GENRE_SORTS[0]!), true);
  assert.equal(genreSortHasSpine(GENRE_SORTS[1]!), false);
});

test("the sort button and the menu read each order in both languages", () => {
  assert.equal(sortLabelFor("en")(GENRE_SORTS[0]!), "Name, A to Z");
  assert.equal(sortLabelFor("en")(GENRE_SORTS[1]!), "Most songs");
  assert.equal(sortLabelFor("pt-BR")(GENRE_SORTS[0]!), "Nome, A a Z");
  assert.equal(sortLabelFor("pt-BR")(GENRE_SORTS[1]!), "Mais músicas");
});
