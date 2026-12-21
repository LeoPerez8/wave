import assert from "node:assert/strict";
import { test } from "node:test";
import { type YtAlbumSong } from "@wave/core";
import { releaseCandidates, shareReleaseCandidates } from "./releaseCandidates.ts";

const song = (videoId: string, artist: string): YtAlbumSong => ({
  videoId,
  title: videoId,
  artists: [artist],
  album: null,
  albumId: null,
  durationMs: 1,
  artworkUrl: null,
  explicit: false,
});

test("a stale lookup and another account's session never use personal releases", () => {
  const single = song("single", "Singer");
  let current = true;
  shareReleaseCandidates([single], () => current);
  assert.deepEqual(releaseCandidates({}), [single]);
  assert.deepEqual(
    releaseCandidates({
      tasteMembers: [
        {
          accountId: "guest",
          name: "Guest",
          summary: {
            at: 0,
            orbit: [],
            taste: { songs: [], artists: [], genres: [] },
            disliked: [],
          },
        },
      ],
    }),
    [],
  );
  current = false;
  assert.deepEqual(releaseCandidates({}), []);
});
