import assert from "node:assert/strict";
import { test } from "node:test";

import {
  albumSpineEntries,
  browseSortHasSpine,
  browseSortsFor,
  readBrowseSort,
  sortAlbums,
  sortLabelFor,
  sortNames,
  writeBrowseSort,
  type BrowseSort,
} from "./index.ts";

const BY_NAME: BrowseSort = { key: "name", descending: false };
const MOST_SONGS: BrowseSort = { key: "songCount", descending: true };

const named = (name: string, trackCount: number) => ({
  name,
  sort: name.toLowerCase(),
  trackCount,
});
const genres = [
  named("Jazz", 40),
  named("Blues", 12),
  named("Rock", 602),
  named("Alternative", 40),
];
const names = (list: readonly { name: string }[]) => list.map(({ name }) => name);

let nextId = 1;
const album = (title: string, artist: string, year: number | null, addedAt: number) => ({
  id: nextId++,
  title,
  titleSort: title.toLowerCase(),
  artistSort: artist.toLowerCase(),
  year,
  addedAt,
});
// Out of order on purpose: two albums share a title, two a year and two a date, two have no year.
const albums = [
  album("Tides", "Moss", 1999, 30),
  album("Anthem", "Zephyr", null, 20),
  album("Harbour", "Moss", 2011, 50),
  album("Anthem", "Cedar", 2011, 20),
  album("Lanterns", "Birch", null, 10),
];
const albumsBy = (key: "name" | "artist" | "year" | "added", descending: boolean) =>
  sortAlbums(albums, { key, descending }).map((row) => `${row.title}/${row.artistSort}`);

test("Artists and Genres offer Name, A to Z, then Most songs", () => {
  for (const list of ["artists", "genres"] as const)
    assert.deepEqual(browseSortsFor(list), [BY_NAME, MOST_SONGS]);
});

test("Albums offer name, artist, year and date added both ways, the newest leading for dates", () => {
  assert.deepEqual(
    browseSortsFor("albums").map(({ key, descending }) => `${key} ${descending ? "down" : "up"}`),
    [
      "name up",
      "name down",
      "artist up",
      "artist down",
      "year down",
      "year up",
      "added down",
      "added up",
    ],
  );
});

test("by name, genres and artists keep their sort keys' order", () => {
  assert.deepEqual(names(sortNames(genres, BY_NAME)), ["Alternative", "Blues", "Jazz", "Rock"]);
});

test("by most songs, the largest leads and equal ones fall back to name order", () => {
  assert.deepEqual(names(sortNames(genres, MOST_SONGS)), ["Rock", "Alternative", "Jazz", "Blues"]);
});

test("albums by name go by title, and one title's albums by artist whichever way", () => {
  assert.deepEqual(albumsBy("name", false), [
    "Anthem/cedar",
    "Anthem/zephyr",
    "Harbour/moss",
    "Lanterns/birch",
    "Tides/moss",
  ]);
  assert.deepEqual(albumsBy("name", true), [
    "Tides/moss",
    "Lanterns/birch",
    "Harbour/moss",
    "Anthem/cedar",
    "Anthem/zephyr",
  ]);
});

test("albums by artist keep one artist's albums in name order whichever way", () => {
  assert.deepEqual(albumsBy("artist", false), [
    "Lanterns/birch",
    "Anthem/cedar",
    "Harbour/moss",
    "Tides/moss",
    "Anthem/zephyr",
  ]);
  assert.deepEqual(albumsBy("artist", true), [
    "Anthem/zephyr",
    "Harbour/moss",
    "Tides/moss",
    "Anthem/cedar",
    "Lanterns/birch",
  ]);
});

test("albums by year keep those without one last, in name order, whichever way", () => {
  assert.deepEqual(albumsBy("year", true), [
    "Anthem/cedar",
    "Harbour/moss",
    "Tides/moss",
    "Anthem/zephyr",
    "Lanterns/birch",
  ]);
  assert.deepEqual(albumsBy("year", false), [
    "Tides/moss",
    "Anthem/cedar",
    "Harbour/moss",
    "Anthem/zephyr",
    "Lanterns/birch",
  ]);
});

test("albums by date added keep name order within a date, whichever way", () => {
  assert.deepEqual(albumsBy("added", true), [
    "Harbour/moss",
    "Tides/moss",
    "Anthem/cedar",
    "Anthem/zephyr",
    "Lanterns/birch",
  ]);
  assert.deepEqual(albumsBy("added", false), [
    "Lanterns/birch",
    "Anthem/cedar",
    "Anthem/zephyr",
    "Tides/moss",
    "Harbour/moss",
  ]);
});

test("albums alike in name and artist keep one order, by id", () => {
  const twins = [
    { ...albums[0]!, id: 92 },
    { ...albums[0]!, id: 91 },
  ];
  for (const sort of browseSortsFor("albums"))
    assert.deepEqual(
      sortAlbums(twins, sort).map(({ id }) => id),
      [91, 92],
    );
});

test("a list already in the order asked for comes back as it is", () => {
  const inOrder = sortAlbums(albums, BY_NAME);
  assert.equal(sortAlbums(inOrder, BY_NAME), inOrder);
  assert.notEqual(inOrder, albums);
});

test("a chosen sort survives a restart; anything else read back is by name", () => {
  for (const list of ["albums", "artists", "genres"] as const) {
    for (const sort of browseSortsFor(list))
      assert.deepEqual(readBrowseSort(list, writeBrowseSort(sort)), sort);
    for (const saved of [null, "not json", '{"key":"title","descending":false}'])
      assert.deepEqual(readBrowseSort(list, saved), BY_NAME);
  }
  // Another list's order isn't on offer.
  assert.deepEqual(readBrowseSort("artists", '{"key":"year","descending":true}'), BY_NAME);
});

test("the order Genres saved before Albums and Artists had one still reads", () => {
  assert.deepEqual(readBrowseSort("genres", '{"key":"songCount","descending":true}'), MOST_SONGS);
});

test("only a list by name has the A–Z spine among artists and genres", () => {
  assert.equal(browseSortHasSpine(BY_NAME), true);
  assert.equal(browseSortHasSpine(MOST_SONGS), false);
});

test("the albums' spine follows the sort: letters by name or artist, years by year or date added", () => {
  const added = (year: number) => new Date(year, 5, 15).getTime();
  const many = [1999, null, 2011].flatMap((year, group) =>
    Array.from({ length: 10 }, (_, at) =>
      album(`${"TAH"[group]} ${at}`, "MZC"[group]!, year, added(2022 + group)),
    ),
  );
  const spine = (key: BrowseSort["key"], descending: boolean) => {
    const sort = { key, descending };
    return albumSpineEntries(sortAlbums(many, sort), sort).map((e) => `${e.letter}@${e.index}`);
  };
  assert.deepEqual(spine("name", false), ["A@0", "H@10", "T@20"]);
  assert.deepEqual(spine("artist", true), ["Z@0", "M@10", "C@20"]);
  // The albums without a year are last either way, with no place of their own.
  assert.deepEqual(spine("year", true), ["2011@0", "1999@10"]);
  assert.deepEqual(spine("year", false), ["1999@0", "2011@10"]);
  assert.deepEqual(spine("added", true), ["2024@0", "2023@10", "2022@20"]);
});

test("the sort button and the menu read each order in both languages", () => {
  const read = (language: "en" | "pt-BR") => browseSortsFor("albums").map(sortLabelFor(language));
  assert.deepEqual(read("en"), [
    "Name, A to Z",
    "Name, Z to A",
    "Artist, A to Z",
    "Artist, Z to A",
    "Year, newest first",
    "Year, oldest first",
    "Date added, newest first",
    "Date added, oldest first",
  ]);
  assert.deepEqual(read("pt-BR").slice(4, 6), [
    "Ano, mais recentes primeiro",
    "Ano, mais antigas primeiro",
  ]);
  assert.equal(sortLabelFor("en")(MOST_SONGS), "Most songs");
  assert.equal(sortLabelFor("pt-BR")(MOST_SONGS), "Mais músicas");
});
