/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { sql } from "drizzle-orm";

import { selectAlbumDetail, selectAlbumSongIds, selectAlbums } from "./albums.ts";
import { addTrack, openTestDatabase, traceQueries, type TestDatabase } from "./testDatabase.ts";

let db: TestDatabase;

beforeEach(async () => {
  db = await openTestDatabase();
  addTrack(db, { title: "Airbag", album: "OK Computer", artist: "Radiohead" });
  addTrack(db, { title: "Paranoid Android", album: "OK Computer", artist: "Radiohead" });
  addTrack(db, { title: "Everything", album: "Kid A", artist: "Radiohead" });
  addTrack(db, { title: "Intro", album: "Discovery", artist: "Daft Punk" });
  addTrack(db, { title: "Intro (live)", album: "Discovery", artist: "Abba" });
  addTrack(db, { title: "Bloom", album: "The King of Limbs", artist: "Radiohead" });
});

const titles = (page: { offset: number; limit: number } | undefined) =>
  selectAlbums(db, undefined, page).map((album) => `${album.title} / ${album.albumArtist}`);

describe("selectAlbums", () => {
  test("lists every album by title, then album artist, with its track count", () => {
    assert.deepEqual(titles(undefined), [
      "Discovery / Abba",
      "Discovery / Daft Punk",
      "Kid A / Radiohead",
      "OK Computer / Radiohead",
      "The King of Limbs / Radiohead",
    ]);
    assert.equal(selectAlbums(db, undefined)[3]?.trackCount, 2);
  });

  test("carries what Albums sorts by: its artist's sort key and its newest song's date", () => {
    db.run(sql`UPDATE tracks SET added_at = 100`);
    db.run(sql`UPDATE tracks SET added_at = 300 WHERE title = 'Airbag'`);
    const read = traceQueries(db, () => selectAlbums(db, undefined));
    const added = read.result.map((album) => [album.title, album.artistSort, album.addedAt]);
    assert.deepEqual(added.slice(2, 4), [
      ["Kid A", "radiohead", 100],
      ["OK Computer", "radiohead", 300],
    ]);
    assert.equal(read.queries.length, 1);
  });

  test("a page is a window of that order", () => {
    assert.deepEqual(titles({ offset: 1, limit: 2 }), [
      "Discovery / Daft Punk",
      "Kid A / Radiohead",
    ]);
    assert.deepEqual(titles({ offset: 4, limit: 10 }), ["The King of Limbs / Radiohead"]);
    assert.deepEqual(titles({ offset: 5, limit: 10 }), []);
  });
});

describe("selectAlbumSongIds", () => {
  test("an album's songs as its page lists them, ids alone, for Add to Playlist's marks", () => {
    const album = selectAlbums(db, undefined).find((row) => row.title === "OK Computer")!;
    const detail = selectAlbumDetail(db, album.id)!;
    assert.deepEqual(
      [...selectAlbumSongIds(db, album.id)].sort((x, y) => x - y),
      detail.tracks.map((song) => song.id).sort((x, y) => x - y),
    );
    assert.equal(selectAlbumSongIds(db, album.id).length, 2);
  });
});
