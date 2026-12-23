/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";
import { RECOGNIZED_SONGS_KEPT } from "@wave/core";
import { eq } from "drizzle-orm";

import { addTrack, openTestDatabase } from "./testDatabase.ts";
import {
  clearRecognizedSongs,
  keepRecognizedSong,
  listRecognizedSongs,
  removeRecognizedSong,
  restoreRecognizedSongs,
} from "./recognizedSongs.ts";
import { tracks } from "./schema.ts";

test("matches are kept newest first, each repeat a row of its own", async () => {
  const db = await openTestDatabase();
  keepRecognizedSong(db, "first", 1000, null);
  keepRecognizedSong(db, "second", 3000, null);
  keepRecognizedSong(db, "first", 2000, null);
  assert.deepEqual(
    listRecognizedSongs(db).map(({ match, at }) => [match, at]),
    [
      ["second", 3000],
      ["first", 2000],
      ["first", 1000],
    ],
  );
});

test("a Library match shows its song's cover while the song is there", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Song", artworkHash: "abc" });
  keepRecognizedSong(db, "library", 1000, id);
  keepRecognizedSong(db, "stream", 2000, null);
  assert.deepEqual(
    listRecognizedSongs(db).map(({ match, files }) => [match, files]),
    [
      ["stream", null],
      ["library", { thumbPath: "/covers/abc.thumb.jpg", artworkPath: "/covers/abc.jpg" }],
    ],
  );
  db.delete(tracks).where(eq(tracks.id, id)).run();
  assert.deepEqual(
    listRecognizedSongs(db).map(({ match, files }) => [match, files]),
    [
      ["stream", null],
      ["library", null],
    ],
  );
});

test("only the newest 500 stay: a new match drops the oldest", async () => {
  const db = await openTestDatabase();
  for (let i = 0; i < RECOGNIZED_SONGS_KEPT; i++) keepRecognizedSong(db, `m${i}`, 1000 + i, null);
  assert.equal(listRecognizedSongs(db).length, RECOGNIZED_SONGS_KEPT);
  keepRecognizedSong(db, "newest", 5000, null);
  const kept = listRecognizedSongs(db);
  assert.equal(kept.length, RECOGNIZED_SONGS_KEPT);
  assert.equal(kept[0]?.match, "newest");
  assert.equal(kept.at(-1)?.match, "m1");
});

test("Remove takes one match off; Clear history takes them all", async () => {
  const db = await openTestDatabase();
  keepRecognizedSong(db, "a", 1000, null);
  keepRecognizedSong(db, "b", 2000, null);
  keepRecognizedSong(db, "c", 3000, null);
  const b = listRecognizedSongs(db).find(({ match }) => match === "b")!;
  removeRecognizedSong(db, b.id);
  assert.deepEqual(
    listRecognizedSongs(db).map(({ match }) => match),
    ["c", "a"],
  );
  clearRecognizedSongs(db);
  assert.deepEqual(listRecognizedSongs(db), []);
});

test("Undo puts a removed match, and a cleared list, back as they were", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Song", artworkHash: "abc" });
  // Two at the same time are told apart by their ids.
  keepRecognizedSong(db, "a", 1000, id);
  keepRecognizedSong(db, "b", 1000, null);
  keepRecognizedSong(db, "c", 3000, null);
  const before = listRecognizedSongs(db);
  restoreRecognizedSongs(db, removeRecognizedSong(db, before[1]!.id));
  assert.deepEqual(listRecognizedSongs(db), before);
  assert.deepEqual(removeRecognizedSong(db, -1), []);

  const cleared = clearRecognizedSongs(db);
  keepRecognizedSong(db, "since", 4000, null);
  restoreRecognizedSongs(db, cleared);
  restoreRecognizedSongs(db, cleared);
  assert.deepEqual(listRecognizedSongs(db).slice(1), before);
  assert.equal(listRecognizedSongs(db)[0]?.match, "since");
});

test("Undo of a full list's clear keeps the newest 500", async () => {
  const db = await openTestDatabase();
  for (let i = 0; i < RECOGNIZED_SONGS_KEPT; i++) keepRecognizedSong(db, `m${i}`, 1000 + i, null);
  const cleared = clearRecognizedSongs(db);
  keepRecognizedSong(db, "since", 5000, null);
  restoreRecognizedSongs(db, cleared);
  const kept = listRecognizedSongs(db);
  assert.equal(kept.length, RECOGNIZED_SONGS_KEPT);
  assert.deepEqual([kept[0]?.match, kept.at(-1)?.match], ["since", "m1"]);
});
