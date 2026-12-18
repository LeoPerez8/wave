import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PLAYLIST_SONG_SORTS,
  playlistSongSortLabelFor,
  songSortLabelFor,
  songSortsFor,
  sortMenuFor,
  sortMenuLayout,
  type SortMenuRow,
} from "./index.ts";

/** Each row as "Name: pill, pill*", the selected pill starred; a one-way row reads its name alone. */
const read = <S>(rows: readonly SortMenuRow<S>[]): string[] =>
  rows.map(({ name, choices }) =>
    choices.length === 1 && choices[0]?.pill === null
      ? `${name}${choices[0].selected ? "*" : ""}`
      : `${name}: ${choices.map(({ pill, selected }) => `${pill}${selected ? "*" : ""}`).join(", ")}`,
  );

test("Songs' sorts make one row per criterion, both directions on it", () => {
  const rows = sortMenuFor("en")(songSortsFor("songs"), { key: "title", descending: false });
  assert.deepEqual(read(rows), [
    "Song name: A to Z*, Z to A",
    "Artist: A to Z, Z to A",
    "Album: A to Z, Z to A",
    "Date added: Newest, Oldest",
  ]);
});

test("the menu reads in Brazilian Portuguese with the mock's short pills", () => {
  const rows = sortMenuFor("pt-BR")(songSortsFor("songs"), { key: "added", descending: false });
  assert.deepEqual(read(rows), [
    "Nome da música: A a Z, Z a A",
    "Artista: A a Z, Z a A",
    "Álbum: A a Z, Z a A",
    "Data de adição: Recentes, Antigas*",
  ]);
});

test("each choice carries the full option screen readers read", () => {
  const [, , , added] = sortMenuFor("en")(songSortsFor("songs"), {
    key: "title",
    descending: false,
  });
  assert.deepEqual(
    added?.choices.map(({ label }) => label),
    ["Date added, newest first", "Date added, oldest first"],
  );
  const [title] = sortMenuFor("pt-BR")(songSortsFor("songs"), { key: "title", descending: true });
  assert.deepEqual(
    title?.choices.map(({ label }) => label),
    ["Nome da música, A a Z", "Nome da música, Z a A"],
  );
});

test("a choice's label is the one the sort button reads", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const label = songSortLabelFor(language);
    for (const row of sortMenuFor(language)(
      songSortsFor("favorites"),
      songSortsFor("favorites")[0]!,
    ))
      for (const choice of row.choices) assert.equal(choice.label, label(choice.sort));
  }
});

test("a list's own orders lead: Favorites' date starred, an artist's Popular", () => {
  const favorites = sortMenuFor("en")(songSortsFor("favorites"), {
    key: "starred",
    descending: true,
  });
  assert.deepEqual(read(favorites).slice(0, 3), [
    "Date starred: Newest*, Oldest",
    "Last played: Oldest, Newest",
    "Song name: A to Z, Z to A",
  ]);
  const artist = sortMenuFor("en")(songSortsFor("artist"), { key: "popular", descending: false });
  assert.deepEqual(read(artist).slice(0, 2), ["Popular*", "Song name: A to Z, Z to A"]);
  assert.equal(artist[0]?.choices[0]?.label, "Popular");
});

test("a playlist keeps Custom as its own row and ends on release date", () => {
  const rows = sortMenuFor("en")(PLAYLIST_SONG_SORTS, { key: "custom", descending: false });
  assert.deepEqual(read(rows), [
    "Custom*",
    "Song name: A to Z, Z to A",
    "Artist: A to Z, Z to A",
    "Album: A to Z, Z to A",
    "Date added: Newest, Oldest",
    "Release date: Oldest, Newest",
  ]);
  const label = playlistSongSortLabelFor("en");
  for (const row of rows)
    for (const choice of row.choices) assert.equal(choice.label, label(choice.sort));
});

test("choices hand back the very sorts offered", () => {
  const [custom, title] = sortMenuFor("en")(PLAYLIST_SONG_SORTS, {
    key: "title",
    descending: true,
  });
  assert.equal(custom?.choices[0]?.sort, PLAYLIST_SONG_SORTS[0]);
  assert.equal(title?.choices[1]?.sort, PLAYLIST_SONG_SORTS[2]);
  assert.equal(title?.choices[1]?.selected, true);
});

test("release date reads like every other sort", () => {
  assert.equal(
    playlistSongSortLabelFor("en")({ key: "releaseDate", descending: true }),
    "Release date, newest first",
  );
  assert.equal(
    playlistSongSortLabelFor("pt-BR")({ key: "releaseDate", descending: false }),
    "Data de lançamento, mais antigas primeiro",
  );
});

test("a card keeps its rows inline only while every name fits on one line beside its pills", () => {
  assert.equal(sortMenuLayout([1, 1, 1, 1]), "inline");
  assert.equal(sortMenuLayout([1, 2, 1]), "stacked");
  assert.equal(sortMenuLayout([1, 1, 3]), "stacked");
  assert.equal(sortMenuLayout([]), "inline");
});

test("a card waits for every row's name before it picks, unless one already doesn't fit", () => {
  assert.equal(sortMenuLayout([1, undefined, 1]), "pending");
  assert.equal(sortMenuLayout([undefined, 2]), "stacked");
});
