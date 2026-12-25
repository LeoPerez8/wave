import assert from "node:assert/strict";
import { test } from "node:test";
import { tableColumns } from "./tableColumns.ts";

test("song lists show the thumbnail, artist, album, star and time", () => {
  for (const kind of ["songs", "favorites", "playlist", "genre", "artist", "search"] as const)
    assert.deepEqual(tableColumns(kind), {
      picture: "artwork",
      second: "artist",
      third: "album",
      star: true,
      time: true,
    });
});

test("an album's own page shows the track number and no Album column", () => {
  assert.deepEqual(tableColumns("album"), {
    picture: "trackNumber",
    second: "artist",
    third: null,
    star: true,
    time: true,
  });
});

test("the Albums table names each album's artist, with no star column", () => {
  assert.deepEqual(tableColumns("albums"), {
    picture: "artwork",
    second: "songs",
    third: "artist",
    star: false,
    time: true,
  });
});

test("Artists and Playlists have no Artist or star column", () => {
  for (const kind of ["artists", "playlists"] as const)
    assert.deepEqual(tableColumns(kind), {
      picture: "artwork",
      second: "songs",
      third: null,
      star: false,
      time: true,
    });
});

test("Genres has names and counts alone: no cover, and no length, which would read its songs", () => {
  assert.deepEqual(tableColumns("genres"), {
    picture: null,
    second: "songs",
    third: null,
    star: false,
    time: false,
  });
});
