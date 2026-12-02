import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  keepYtAlbumSongCount,
  readKeptYtAlbumSongCounts,
  ytAlbumPageSongCount,
  ytAlbumSongCountsToRead,
  type YtAlbumPageTrack,
} from "./index.ts";

const track = (videoId: string): YtAlbumPageTrack => ({
  videoId,
  title: `Song ${videoId}`,
  trackNumber: 1,
  artists: ["Artist"],
  durationMs: 180_000,
  explicit: false,
});

const page = (...videoIds: string[]) => ({
  title: "Album",
  artists: ["Artist"],
  year: 2026,
  artworkUrl: "https://lh3/cover",
  tracks: videoIds.map(track),
});

describe("ytAlbumPageSongCount", () => {
  test("a one-song album page gives its count and its song, on that album", () => {
    assert.deepEqual(ytAlbumPageSongCount("MPREb_one", page("v1")), {
      songCount: 1,
      song: {
        videoId: "v1",
        title: "Song v1",
        artists: ["Artist"],
        album: "Album",
        albumId: "MPREb_one",
        durationMs: 180_000,
        artworkUrl: "https://lh3/cover",
        explicit: false,
      },
    });
  });

  test("a longer album page keeps only its count", () => {
    assert.deepEqual(ytAlbumPageSongCount("MPREb_two", page("v1", "v2")), {
      songCount: 2,
      song: null,
    });
  });
});

describe("keepYtAlbumSongCount", () => {
  test("keeps the latest read first and drops the oldest past the cap", () => {
    let kept = {};
    kept = keepYtAlbumSongCount(kept, "a", { songCount: 2, song: null }, 2);
    kept = keepYtAlbumSongCount(kept, "b", { songCount: 3, song: null }, 2);
    kept = keepYtAlbumSongCount(kept, "c", { songCount: 4, song: null }, 2);
    assert.deepEqual(Object.keys(kept), ["c", "b"]);
  });

  test("reading an album again moves it to the front with its new count", () => {
    let kept = {};
    kept = keepYtAlbumSongCount(kept, "a", { songCount: 2, song: null }, 5);
    kept = keepYtAlbumSongCount(kept, "b", { songCount: 3, song: null }, 5);
    kept = keepYtAlbumSongCount(kept, "a", { songCount: 5, song: null }, 5);
    assert.deepEqual(kept, {
      a: { songCount: 5, song: null },
      b: { songCount: 3, song: null },
    });
  });
});

describe("readKeptYtAlbumSongCounts", () => {
  test("what was written reads back the same", () => {
    const kept = keepYtAlbumSongCount(
      {},
      "MPREb_one",
      ytAlbumPageSongCount("MPREb_one", page("v1")),
      5,
    );
    assert.deepEqual(readKeptYtAlbumSongCounts(JSON.parse(JSON.stringify(kept))), kept);
  });

  test("leaves out entries that aren't counts, and reads anything else as nothing kept", () => {
    assert.deepEqual(
      readKeptYtAlbumSongCounts({
        good: { songCount: 2, song: null },
        noCount: { song: null },
        badSong: { songCount: 1, song: { title: "no video" } },
      }),
      { good: { songCount: 2, song: null } },
    );
    assert.deepEqual(readKeptYtAlbumSongCounts(null), {});
    assert.deepEqual(readKeptYtAlbumSongCounts("x"), {});
    assert.deepEqual(readKeptYtAlbumSongCounts([1]), {});
  });
});

describe("ytAlbumSongCountsToRead", () => {
  test("asks once for each album shown whose count isn't kept or already asked", () => {
    assert.deepEqual(
      ytAlbumSongCountsToRead(
        ["a", "b", "a", "c", "d"],
        { b: { songCount: 2, song: null } },
        new Set(["c"]),
      ),
      ["a", "d"],
    );
  });
});
