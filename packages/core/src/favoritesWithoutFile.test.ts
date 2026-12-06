import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  favoriteWithoutFileVideo,
  readPlaylistEntrySong,
  settleFavoritesWithoutFile,
  writePlaylistEntrySong,
  ytFavoriteWithoutFile,
  type FavoriteWithoutFile,
  type YtSong,
} from "./index.ts";

const ytSong = (videoId: string, title: string, durationMs: number | null): YtSong => ({
  videoId,
  title,
  artists: ["Daft Punk"],
  album: "Random Access Memories",
  durationMs,
  artworkUrl: null,
  explicit: false,
});

/** [song] starred, as the table keeps it (`ytFavoriteWithoutFile`), at [addedAt]. */
const starred = (song: YtSong, addedAt: number): FavoriteWithoutFile => {
  const { id, song: entry } = ytFavoriteWithoutFile(song);
  const stored = readPlaylistEntrySong(writePlaylistEntrySong(entry));
  assert.ok(stored !== null);
  return { id, song: stored, addedAt };
};

/** Two YT Music songs starred that the Library didn't have. */
const favorites = [
  starred(ytSong("crush", "Instant Crush", 337_000), 100),
  starred(ytSong("touch", "Touch", 498_000), 200),
];

const song = (
  id: number,
  title: string,
  durationMs: number,
  videoId: string | null = null,
  artist = "Daft Punk",
  recordingKey: string | null = null,
) => ({ id, title, artist, durationMs, videoId, recordingKey });

describe("ytFavoriteWithoutFile", () => {
  test("a YT Music song starred is kept under its video, as a playlist keeps it", () => {
    const crush = ytSong("crush", "Instant Crush", 337_000);
    const favorite = ytFavoriteWithoutFile(crush);
    assert.equal(favorite.id, "yt:crush");
    assert.deepEqual(readPlaylistEntrySong(writePlaylistEntrySong(favorite.song)), {
      source: "stream",
      song: { ...crush, albumId: null },
    });
    assert.equal(favoriteWithoutFileVideo(favorite), "crush");
  });

  test("a song that left the Library with no video has none", () => {
    assert.equal(
      favoriteWithoutFileVideo({
        id: "touch\u001fdaft punk",
        song: {
          source: "unsearched",
          song: {
            title: "Touch",
            artists: ["Daft Punk"],
            album: null,
            durationMs: 498_000,
            artworkUrl: null,
          },
        },
      }),
      null,
    );
  });
});

describe("settleFavoritesWithoutFile", () => {
  test("a download from the starred video stars it with its star date, whatever its tags say", () => {
    assert.deepEqual(
      settleFavoritesWithoutFile(favorites, [
        song(7, "Instant Crush (feat. Julian Casablancas)", 0, "crush"),
      ]),
      { star: [{ trackId: 7, addedAt: 100 }], settled: ["yt:crush"] },
    );
  });

  test("a scanned file or another download of the recording stars it too", () => {
    assert.deepEqual(settleFavoritesWithoutFile(favorites, [song(8, "Touch", 499_000)]), {
      star: [{ trackId: 8, addedAt: 200 }],
      settled: ["yt:touch"],
    });
  });

  test("a file with the recording key of a song that left the Library meets its star again", () => {
    const left: FavoriteWithoutFile = {
      id: "touch-key",
      song: {
        source: "unsearched",
        song: {
          title: "Touch",
          artists: ["Daft Punk"],
          album: null,
          durationMs: null,
          artworkUrl: null,
        },
      },
      addedAt: 300,
    };
    assert.deepEqual(
      settleFavoritesWithoutFile(
        [left],
        [song(9, "Touch (Remix)", 620_000, null, "X", "touch-key")],
      ),
      { star: [{ trackId: 9, addedAt: 300 }], settled: ["touch-key"] },
    );
  });

  test("another take of the song, or someone else's, settles nothing", () => {
    assert.deepEqual(
      settleFavoritesWithoutFile(favorites, [
        song(9, "Touch", 620_000),
        song(10, "Instant Crush", 337_000, null, "Smash Mouth"),
      ]),
      { star: [], settled: [] },
    );
  });

  test("a song starred under two videos is starred once, at the earlier date, and settles both", () => {
    const twice = [...favorites, starred(ytSong("crush-video", "Instant Crush", 338_000), 50)];
    assert.deepEqual(settleFavoritesWithoutFile(twice, [song(7, "Instant Crush", 337_000)]), {
      star: [{ trackId: 7, addedAt: 50 }],
      settled: ["yt:crush", "yt:crush-video"],
    });
  });

  test("nothing starred settles nothing", () => {
    assert.deepEqual(settleFavoritesWithoutFile([], [song(7, "Instant Crush", 337_000)]), {
      star: [],
      settled: [],
    });
  });
});
