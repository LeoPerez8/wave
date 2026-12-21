import assert from "node:assert/strict";
import { test } from "node:test";
import { finishSteps, type YtAlbumSong } from "@wave/core";
import {
  allowedRadioSongs,
  releaseCandidates,
  shareReleaseCandidates,
} from "./releaseCandidates.ts";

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

test("Magic Queue can rank a release by a radio artist without adding unrelated or repeated videos", () => {
  const single = song("single", "Singer");
  const known = song("known", "Singer");
  const unrelated = song("other", "Other");
  const radio = [known];
  const bySeed = song("fresh", "SEED");
  const seed = { id: "seed", title: "seed", artists: ["Seed"], durationMs: null };
  const read = [{ seed, page: { songs: radio, continuation: null } }];
  const releases = [single, known, unrelated, bySeed];
  const ranked = finishSteps(allowedRadioSongs(read, releases, () => true));
  assert.deepEqual(ranked[0]?.audio, [known, single, bySeed]);
  assert.deepEqual(
    finishSteps(allowedRadioSongs(read, releases, (_, artists) => !artists.includes("SEED")))[0]
      ?.audio,
    [known, single],
  );
  assert.deepEqual(finishSteps(allowedRadioSongs(read, [], () => true))[0]?.audio, [known]);
  assert.deepEqual(radio, [known]);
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
