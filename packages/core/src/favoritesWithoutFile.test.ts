import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  favoriteWithoutFileVideo,
  readPlaylistEntrySong,
  writePlaylistEntrySong,
  ytFavoriteWithoutFile,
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
