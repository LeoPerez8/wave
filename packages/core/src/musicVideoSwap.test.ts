import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ORIGINAL_SEARCH_AGAIN_MS,
  entryVideoType,
  healthCount,
  healthRow,
  inferredTrackVideoType,
  isMusicVideo,
  libraryHealth,
  originalSearchDue,
  recordedVideoType,
  swapsNewestFirst,
  swapsOnItsOwn,
  undoEntrySwap,
  type EntrySwap,
  type HealthContext,
  type HealthSong,
  type YtSong,
} from "./index.ts";

const yt = (videoId: string, over: Partial<YtSong> = {}): YtSong => ({
  videoId,
  title: "Like A Villain",
  artists: ["Bad Omens"],
  album: null,
  durationMs: 250_000,
  artworkUrl: null,
  explicit: false,
  ...over,
});

describe("video types", () => {
  it("records YouTube Music's kinds", () => {
    assert.equal(recordedVideoType("MUSIC_VIDEO_TYPE_ATV"), "song");
    assert.equal(recordedVideoType("MUSIC_VIDEO_TYPE_OMV"), "omv");
    assert.equal(recordedVideoType("MUSIC_VIDEO_TYPE_UGC"), "ugc");
    assert.equal(recordedVideoType("MUSIC_VIDEO_TYPE_PODCAST_EPISODE"), null);
    assert.equal(recordedVideoType(undefined), null);
  });

  it("infers a video for a file with a video id that came without an album", () => {
    assert.equal(inferredTrackVideoType({ videoType: null, albumless: "video" }), "video");
    assert.equal(inferredTrackVideoType({ videoType: null, albumless: "song" }), null);
    assert.equal(inferredTrackVideoType({ videoType: null, albumless: null }), null);
    assert.equal(inferredTrackVideoType({ videoType: "song", albumless: "video" }), "song");
  });

  it("infers an official video for an entry the video fallback matched", () => {
    assert.equal(entryVideoType({}, true), "omv");
    assert.equal(entryVideoType({}), null);
    assert.equal(entryVideoType({ videoType: "MUSIC_VIDEO_TYPE_ATV" }, true), "song");
  });

  it("counts official, user and inferred videos as music videos", () => {
    assert.deepEqual((["song", "omv", "ugc", "video", null] as const).map(isMusicVideo), [
      false,
      true,
      true,
      true,
      false,
    ]);
  });
});

describe("searching again", () => {
  const now = 1_800_000_000_000;
  it("searches what was never searched", () => assert.equal(originalSearchDue(null, now), true));
  it("waits 30 days after a miss", () => {
    assert.equal(
      originalSearchDue({ at: now - ORIGINAL_SEARCH_AGAIN_MS + 1, found: null }, now),
      false,
    );
    assert.equal(originalSearchDue({ at: now - ORIGINAL_SEARCH_AGAIN_MS, found: null }, now), true);
  });
  it("never searches a found original again", () =>
    assert.equal(originalSearchDue({ at: 0, found: yt("orig") }, now), false));
});

describe("automatic swap", () => {
  const omv = yt("omv", { videoType: "MUSIC_VIDEO_TYPE_OMV" });
  const ugc = yt("ugc", { videoType: "MUSIC_VIDEO_TYPE_UGC" });
  const original = yt("orig", { videoType: "MUSIC_VIDEO_TYPE_ATV", durationMs: 238_000 });

  it("swaps a music video entry once an original is found", () => {
    assert.equal(swapsOnItsOwn("e1", omv, original, new Set()), true);
    assert.equal(swapsOnItsOwn("e2", ugc, original, new Set()), true);
  });
  it("leaves it while no original was found", () =>
    assert.equal(swapsOnItsOwn("e1", omv, null, new Set()), false));
  it("leaves a song's own audio", () =>
    assert.equal(swapsOnItsOwn("e1", original, yt("other"), new Set()), false));
  it("never swaps an entry whose swap was undone", () =>
    assert.equal(swapsOnItsOwn("e1", omv, original, new Set(["e1"])), false));

  it("undo brings the video back to the same entry", () => {
    const swap: EntrySwap = { entry: "e1", playlistId: 3, video: omv, original, at: 5 };
    assert.deepEqual(undoEntrySwap(swap), { entry: "e1", song: omv });
  });

  it("lists swaps newest first", () => {
    const a: EntrySwap = { entry: "a", playlistId: 1, video: omv, original, at: 1 };
    const b: EntrySwap = { entry: "b", playlistId: 1, video: omv, original, at: 2 };
    assert.deepEqual(
      swapsNewestFirst([a, b]).map((s) => s.entry),
      ["b", "a"],
    );
  });
});

describe("Music Videos in Library Health", () => {
  const song = (id: number, over: Partial<HealthSong> = {}): HealthSong => ({
    id,
    path: `/music/${id}.m4a`,
    albumId: 1,
    recordingKey: null,
    durationMs: 200_000,
    hasLyrics: true,
    genre: "Rock",
    trackNumber: id,
    year: 2001,
    explicit: "clean",
    thumbPath: "/t.jpg",
    albumless: null,
    ...over,
  });
  const context: HealthContext = {
    online: true,
    lookupsOn: true,
    run: null,
    lookedUp: [],
    stopped: null,
  };

  it("counts a video only once its original was found, against the share in order", () => {
    const health = libraryHealth([
      song(1, { albumless: "video", originalFound: true }),
      song(2, { albumless: "video" }),
      song(3),
      song(4),
    ]);
    assert.equal(healthCount(health, "videos"), 1);
    assert.equal(health.percent, 75);
  });

  it("offers See, and says Swapping while a swap runs", () => {
    assert.deepEqual(healthRow("videos", 2, context), {
      source: "swap",
      action: "see",
      disabled: false,
    });
    assert.equal(healthRow("videos", 2, { ...context, swapping: true }).source, "swapping");
    assert.equal(healthRow("videos", 0, context).source, "none");
  });
});
