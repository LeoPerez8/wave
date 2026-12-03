import assert from "node:assert/strict";
import { test } from "node:test";

import type { SongRow } from "@wave/client";
import type { YtAlbumSong } from "@wave/core";

import {
  createRecapMusicSearchCache,
  recapSearchedSongForSlide,
  recapUnsearchedSong,
} from "./recapMusicSearch.ts";

test("a Recap shares an in-flight search and caches its found song", async () => {
  let resolve!: (song: YtAlbumSong | null) => void;
  let searches = 0;
  const cache = createRecapMusicSearchCache(() => {
    searches++;
    return new Promise((done) => {
      resolve = done;
    });
  });
  const track = { id: 42 } as SongRow;

  const first = cache.search(track);
  const repeated = cache.search(track);
  assert.equal(searches, 1);
  resolve({ videoId: "matched-video" } as YtAlbumSong);
  assert.deepEqual(await first, { videoId: "matched-video" });
  assert.deepEqual(await repeated, { videoId: "matched-video" });
  assert.deepEqual(await cache.search(track), { videoId: "matched-video" });
  assert.equal(searches, 1);
});

test("a Recap caches an empty or failed search as silent", async () => {
  let searches = 0;
  const cache = createRecapMusicSearchCache(async () => {
    searches++;
    throw new Error("YT Music unavailable");
  });
  const track = { id: 17 } as SongRow;

  assert.equal(await cache.search(track), null);
  assert.equal(await cache.search(track), null);
  assert.equal(searches, 1);
});

test("a lookup that finishes after its slide moved on cannot start that song late", () => {
  const found = { videoId: "matched-video" } as YtAlbumSong;
  assert.equal(recapSearchedSongForSlide({ slide: 3, trackId: 42, song: found }, 4, 42), null);
  assert.equal(recapSearchedSongForSlide({ slide: 3, trackId: 42, song: found }, 3, 7), null);
  assert.equal(recapSearchedSongForSlide({ slide: 3, trackId: 42, song: found }, 3, 42), found);
});

test("a deleted Library song is searched by its title and artist as an unsearched entry is", () => {
  assert.deepEqual(
    recapUnsearchedSong({
      title: "Song title",
      artist: "Artist A, Artist B",
      album: "Album title",
      durationMs: 123_000,
    } as SongRow),
    {
      title: "Song title",
      artists: ["Artist A, Artist B"],
      album: "Album title",
      durationMs: 123_000,
      artworkUrl: null,
    },
  );
});
