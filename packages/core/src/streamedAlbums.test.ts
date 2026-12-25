import assert from "node:assert/strict";
import { test } from "node:test";

import {
  keepStreamedAlbum,
  readStreamedAlbums,
  storedStreamedAlbums,
  STREAMED_ALBUMS_KEPT,
  streamedAlbumKnown,
  type StreamedAlbum,
  type StreamedAlbums,
} from "./index.ts";

const DAY = 24 * 60 * 60 * 1000;
const found: StreamedAlbum = { albumId: "MPREb_1", title: "Self Aware", at: 0 };
const none: StreamedAlbum = { albumId: null, title: null, at: 0 };

test("an album found stands; no album is looked up again after 30 days", () => {
  const kept: StreamedAlbums = new Map([
    ["a", found],
    ["b", none],
  ]);
  assert.deepEqual(streamedAlbumKnown(kept, "a", 400 * DAY), found);
  assert.deepEqual(streamedAlbumKnown(kept, "b", 30 * DAY - 1), none);
  assert.equal(streamedAlbumKnown(kept, "b", 30 * DAY), undefined);
  assert.equal(streamedAlbumKnown(kept, "c", 0), undefined);
});

test("the answers read back as they were kept, unreadable ones left out", () => {
  const video: StreamedAlbum = { albumId: null, title: "Self Aware", at: 5 };
  const kept: StreamedAlbums = new Map([
    ["a", found],
    ["b", none],
    ["c", video],
  ]);
  assert.deepEqual(readStreamedAlbums(storedStreamedAlbums(kept)), kept);
  assert.equal(readStreamedAlbums(null).size, 0);
  assert.equal(readStreamedAlbums("not json").size, 0);
  const broken = JSON.stringify({
    version: 1,
    albums: [
      ["", null, null, 1],
      ["x", 3, "T", 1],
      ["y", null, "T"],
      ["ok", null, "T", 1],
    ],
  });
  assert.deepEqual([...readStreamedAlbums(broken).keys()], ["ok"]);
});

test("past the most kept, the oldest answer goes", () => {
  let kept: StreamedAlbums = new Map();
  for (let i = 0; i <= STREAMED_ALBUMS_KEPT; i++) kept = keepStreamedAlbum(kept, `v${i}`, found);
  assert.equal(kept.size, STREAMED_ALBUMS_KEPT);
  assert.equal(kept.has("v0"), false);
});
