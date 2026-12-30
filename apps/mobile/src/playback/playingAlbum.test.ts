import assert from "node:assert/strict";
import { test } from "node:test";

import type { StreamedAlbum } from "@wave/core";

import { playingAlbum } from "./playingAlbum.ts";
import { toYtQueueTrack, type QueuedYtSong, type QueueTrack } from "./queueTracks.ts";

const song = (videoId: string, more: Partial<QueuedYtSong> = {}): QueueTrack =>
  toYtQueueTrack(
    {
      videoId,
      title: "Self Aware",
      artists: ["Temper City"],
      album: null,
      durationMs: 180_000,
      artworkUrl: null,
      explicit: false,
      ...more,
    },
    null,
  );

const setup = (...queue: readonly QueueTrack[]) => {
  const tracks = new Map(queue.map((track) => [track.id, track]));
  const state = { playing: queue[0]?.id ?? "", allowed: true, failing: false };
  const reads: string[] = [];
  const answers = new Map<string, StreamedAlbum>();
  const album = playingAlbum({
    playing: () => tracks.get(state.playing) ?? null,
    queued: (id) => tracks.get(id),
    known: (videoId) => answers.get(videoId),
    keep: (videoId, found) => void answers.set(videoId, found),
    now: () => 1,
    allowed: () => state.allowed,
    turn: async () => {},
    albumOf: async (videoId) => {
      reads.push(`watch ${videoId}`);
      if (state.failing) throw new Error("offline");
      return videoId === "none" || videoId === "clip" ? null : `MPREb_${videoId}`;
    },
    originalAlbum: async ({ videoId }) => {
      reads.push(`original ${videoId}`);
      return videoId === "clip" ? "Self Aware" : null;
    },
    titleOf: async (albumId) => {
      reads.push(`album ${albumId}`);
      return `Title of ${albumId}`;
    },
    learn: (track) => {
      tracks.set(track.id, track);
      album.follow();
    },
  });
  const follow = async () => {
    album.follow();
    await album.idle();
  };
  return { tracks, state, reads, follow, album };
};

test("a playing streamed song queued without its album learns its name and id", async () => {
  const { tracks, reads, follow } = setup(song("a"));
  await follow();
  await follow();
  const learnt = tracks.get("yt:a");
  assert.equal(learnt?.album, "Title of MPREb_a");
  assert.equal(learnt?.ytSong?.album, "Title of MPREb_a");
  assert.equal(learnt?.ytSong?.albumId, "MPREb_a");
  assert.equal(learnt?.title, "Self Aware");
  assert.deepEqual(reads, ["watch a", "album MPREb_a"]);
});

test("an album id the song came with saves the watch page", async () => {
  const { reads, follow } = setup(song("a", { albumId: "MPREb_x" }));
  await follow();
  assert.deepEqual(reads, ["album MPREb_x"]);
});

test("nothing is asked for a song whose album is known, or a Library song", async () => {
  const library: QueueTrack = { ...song("a"), id: "7" };
  for (const track of [song("a", { album: "Self Aware", albumId: "MPREb_a" }), library]) {
    const { reads, follow } = setup(track);
    await follow();
    assert.deepEqual(reads, []);
  }
});

test("a song queued with its album's name alone learns the id and keeps the name (#3293)", async () => {
  const { tracks, reads, follow } = setup(song("a", { album: "Self Aware" }));
  await follow();
  await follow();
  const learnt = tracks.get("yt:a");
  assert.equal(learnt?.album, "Self Aware");
  assert.equal(learnt?.ytSong?.album, "Self Aware");
  assert.equal(learnt?.ytSong?.albumId, "MPREb_a");
  assert.deepEqual(reads, ["watch a", "album MPREb_a"]);
});

test("a music video queued with an album's name keeps it, and is asked about once", async () => {
  const { tracks, reads, follow } = setup(song("clip", { album: "Listed" }));
  await follow();
  await follow();
  assert.equal(tracks.get("yt:clip")?.album, "Listed");
  assert.equal(tracks.get("yt:clip")?.ytSong?.albumId ?? null, null);
  assert.deepEqual(reads, ["watch clip", "original clip"]);
});

test("a song without an album is asked about once", async () => {
  const { tracks, state, reads, follow } = setup(song("none"), song("a"));
  await follow();
  state.playing = "yt:a";
  await follow();
  state.playing = "yt:none";
  await follow();
  assert.equal(tracks.get("yt:none")?.album, null);
  assert.deepEqual(reads, ["watch none", "original none", "watch a", "album MPREb_a"]);
});

test("a music video shows its original's album and stays a video without one", async () => {
  const { tracks, reads, follow } = setup(song("clip"));
  await follow();
  await follow();
  const learnt = tracks.get("yt:clip");
  assert.equal(learnt?.album, "Self Aware");
  assert.equal(learnt?.ytSong?.album, null);
  assert.equal(learnt?.ytSong?.albumId ?? null, null);
  assert.deepEqual(reads, ["watch clip", "original clip"]);
});

test("a song queued again without its album takes the answer already found", async () => {
  const { tracks, reads, follow } = setup(song("a"));
  await follow();
  tracks.set("yt:a", song("a"));
  await follow();
  assert.equal(tracks.get("yt:a")?.album, "Title of MPREb_a");
  assert.equal(reads.length, 2);
});

test("a lookup that isn't allowed is asked as soon as it is", async () => {
  const { state, reads, follow } = setup(song("a"));
  state.allowed = false;
  await follow();
  assert.deepEqual(reads, []);
  state.allowed = true;
  await follow();
  assert.equal(reads.length, 2);
});

test("a failed lookup waits for another song to play before it's tried again", async () => {
  const { tracks, state, reads, follow } = setup(
    song("a"),
    song("b", { album: "B", albumId: "MPREb_b" }),
  );
  state.failing = true;
  await follow();
  await follow();
  assert.deepEqual(reads, ["watch a"]);
  state.failing = false;
  state.playing = "yt:b";
  await follow();
  state.playing = "yt:a";
  await follow();
  assert.equal(tracks.get("yt:a")?.album, "Title of MPREb_a");
});

test("a song gone back to while its lookup is under way isn't looked up twice", async () => {
  const { tracks, state, reads, album } = setup(
    song("a"),
    song("b", { album: "B", albumId: "MPREb_b" }),
  );
  album.follow();
  const first = album.idle();
  state.playing = "yt:b";
  album.follow();
  state.playing = "yt:a";
  album.follow();
  await Promise.all([first, album.idle()]);
  assert.deepEqual(reads, ["watch a", "album MPREb_a"]);
  assert.equal(tracks.get("yt:a")?.album, "Title of MPREb_a");
});

test("a song skipped before its turn isn't looked up, and is when it plays again", async () => {
  const { state, reads, follow, album } = setup(
    song("a"),
    song("b", { album: "B", albumId: "MPREb_b" }),
  );
  album.follow();
  state.playing = "yt:b";
  await album.idle();
  assert.deepEqual(reads, []);
  state.playing = "yt:a";
  await follow();
  assert.equal(reads.length, 2);
});
