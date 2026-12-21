import assert from "node:assert/strict";
import { test } from "node:test";

import {
  readPlaylistYtSong,
  writePlaylistYtSong,
  type EntrySwapWrite,
  type OriginalSearch,
  type YtAlbumSong,
} from "@wave/core";

import { runOriginalSearch, type OriginalRunDeps } from "./originalSearchRun.ts";

const yt = (videoId: string, over: Partial<YtAlbumSong> = {}): YtAlbumSong => ({
  videoId,
  title: "Like A Villain",
  artists: ["Bad Omens"],
  album: null,
  albumId: null,
  durationMs: 250_000,
  artworkUrl: null,
  explicit: false,
  ...over,
});
const omv = yt("omv", {
  title: "Like A Villain (Official Video)",
  videoType: "MUSIC_VIDEO_TYPE_OMV",
});
const lyric = yt("lyric", { title: "Just Pretend", videoType: "MUSIC_VIDEO_TYPE_UGC" });
const original = yt("orig", { videoType: "MUSIC_VIDEO_TYPE_ATV", durationMs: 238_000 });
const libraryVideo = {
  videoId: "tox",
  title: "Toxicity",
  artists: ["System Of A Down"],
  durationMs: 220_000,
};

/** A phone with [entries], [searches] kept, and YouTube Music answering by query. */
const phone = (
  entries: readonly YtAlbumSong[],
  searches: ReadonlyMap<string, OriginalSearch> = new Map(),
  answers: (query: string) => readonly YtAlbumSong[] | null = () => [original],
) => {
  const state = {
    passDone: false,
    allowed: true,
    asked: [] as string[],
    kept: new Map(searches),
    swapped: [] as EntrySwapWrite[],
  };
  const deps: OriginalRunDeps = {
    passDone: () => state.passDone,
    markPassDone: () => {
      state.passDone = true;
    },
    allowed: () => state.allowed,
    searches: async () => state.kept,
    videos: async () => ({
      entries: entries.map((song, i) => ({ itemId: i + 1, ytSong: writePlaylistYtSong(song) })),
      library: [libraryVideo],
    }),
    search: async (video) => {
      state.asked.push(video.videoId);
      return answers(video.title);
    },
    keep: async (videoId, at, found) => void state.kept.set(videoId, { at, found }),
    swap: async (writes) => {
      state.swapped.push(...writes);
      return writes.length;
    },
    now: () => 1_000,
  };
  return { state, deps };
};

test("the one-time pass searches every video, swaps what it finds and is recorded", async () => {
  const { state, deps } = phone([omv, lyric, omv], new Map(), (title) =>
    title.startsWith("Like") ? [original] : [],
  );
  const run = await runOriginalSearch(deps);
  assert.deepEqual(run, { pass: true, asked: 3, found: 1, notFound: 2, swapped: 2 });
  assert.deepEqual(state.asked, ["omv", "lyric", "tox"], "each video once, entries first");
  assert.deepEqual(
    state.swapped.map((write) => [write.itemId, readPlaylistYtSong(write.ytSong)?.videoId]),
    [
      [1, "orig"],
      [3, "orig"],
    ],
  );
  assert.equal(state.kept.get("lyric")?.found, null, "a miss is kept with its date");
  assert.equal(state.passDone, true);

  // The next run isn't the pass, and searches nothing found or missed under 30 days ago.
  state.swapped = [];
  const again = await runOriginalSearch(deps);
  assert.equal(again.pass, false);
  assert.equal(again.asked, 0);
});

test("an original found before swaps the entry without a search", async () => {
  const { state, deps } = phone([omv], new Map([["omv", { at: 1, found: original }]]));
  const run = await runOriginalSearch(deps);
  assert.equal(run.swapped, 1);
  assert.deepEqual(state.asked, ["tox"]);
});

test("a failed search or YT Music turned off ends the run, and the pass waits for the next", async () => {
  const failing = phone([omv, lyric], new Map(), () => null);
  const run = await runOriginalSearch(failing.deps);
  assert.deepEqual(run, { pass: true, asked: 0, found: 0, notFound: 0, swapped: 0 });
  assert.equal(failing.state.passDone, false);
  assert.equal(failing.state.kept.size, 0, "a failure isn't a miss");

  const off = phone([omv]);
  off.state.allowed = false;
  await runOriginalSearch(off.deps);
  assert.deepEqual(off.state.asked, []);
  assert.equal(off.state.passDone, false);
});
