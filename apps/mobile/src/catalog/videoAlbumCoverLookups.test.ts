import assert from "node:assert/strict";
import { test } from "node:test";

import type { VideoAlbumCovers } from "@wave/core";

import { VIDEO_ALBUM_COVERS_WAITING, videoAlbumCoverLookups } from "./videoAlbumCoverLookups.ts";

const setup = (albums: Record<string, string | null>, covers: Record<string, string | null>) => {
  let kept: VideoAlbumCovers = new Map();
  const state = { allowed: true, failing: false };
  const reads: string[] = [];
  const lookups = videoAlbumCoverLookups({
    kept: () => kept,
    keep: (videoId, cover) => {
      kept = new Map([...kept, [videoId, cover]]);
    },
    allowed: () => state.allowed,
    turn: async () => {},
    albumOf: async (videoId) => {
      reads.push(`watch ${videoId}`);
      if (state.failing) throw new Error("offline");
      return albums[videoId] ?? null;
    },
    albumCover: async (albumId) => {
      reads.push(`album ${albumId}`);
      return covers[albumId] ?? null;
    },
  });
  const forget = (videoId: string) => {
    kept = new Map([...kept].filter(([id]) => id !== videoId));
  };
  return { lookups, state, reads, kept: () => kept, forget };
};

test("a video's album cover is looked up once and kept", async () => {
  const { lookups, reads, kept } = setup({ v1: "MPREb_1" }, { MPREb_1: "square" });
  lookups.ask("v1");
  lookups.ask("v1");
  await lookups.idle();
  lookups.ask("v1");
  await lookups.idle();
  assert.deepEqual(reads, ["watch v1", "album MPREb_1"]);
  assert.equal(kept().get("v1"), "square");
});

test("a video without an album is kept as having none, and not asked again", async () => {
  const { lookups, reads, kept } = setup({}, {});
  lookups.ask("v2");
  await lookups.idle();
  lookups.ask("v2");
  await lookups.idle();
  assert.deepEqual(reads, ["watch v2"]);
  assert.equal(kept().get("v2"), null);
  assert.equal(kept().has("v2"), true);
});

test("nothing is asked while lookups aren't allowed (YT Music off, unsettled or offline)", async () => {
  const { lookups, state, reads, kept } = setup({ v3: "MPREb_3" }, { MPREb_3: "square" });
  state.allowed = false;
  lookups.ask("v3");
  await lookups.idle();
  assert.deepEqual(reads, []);
  assert.equal(kept().has("v3"), false);
  state.allowed = true;
  lookups.ask("v3");
  await lookups.idle();
  assert.equal(kept().get("v3"), "square");
});

test("a lookup that fails keeps nothing", async () => {
  const { lookups, state, kept } = setup({ v4: "MPREb_4" }, { MPREb_4: "square" });
  state.failing = true;
  lookups.ask("v4");
  await lookups.idle();
  assert.equal(kept().has("v4"), false);
});

test("lookups run one at a time, the newest asked first: the covers on screen now", async () => {
  const { lookups, reads } = setup({ a: "A", b: "B" }, { A: "a", B: "b" });
  lookups.ask("a");
  lookups.ask("b");
  await lookups.idle();
  assert.deepEqual(reads, ["watch b", "album B", "watch a", "album A"]);
});

test("only the newest asks wait; one given up is looked up when it's asked again", async () => {
  const { lookups, reads, kept } = setup({}, {});
  const asked = Array.from({ length: VIDEO_ALBUM_COVERS_WAITING + 1 }, (_, at) => `v${at}`);
  for (const videoId of asked) lookups.ask(videoId);
  await lookups.idle();
  assert.equal(reads.length, VIDEO_ALBUM_COVERS_WAITING);
  assert.equal(kept().has("v0"), false, "the oldest, scrolled past, was given up");
  lookups.ask("v0");
  await lookups.idle();
  assert.equal(kept().has("v0"), true);
});

test("a cover the phone no longer keeps is looked up again", async () => {
  const { lookups, reads, forget } = setup({ v5: "MPREb_5" }, { MPREb_5: "square" });
  lookups.ask("v5");
  await lookups.idle();
  forget("v5");
  lookups.ask("v5");
  await lookups.idle();
  assert.deepEqual(reads, ["watch v5", "album MPREb_5", "watch v5", "album MPREb_5"]);
});
