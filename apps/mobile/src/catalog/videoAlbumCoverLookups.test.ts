import assert from "node:assert/strict";
import { test } from "node:test";

import type { VideoAlbumCovers } from "@wave/core";

import { videoAlbumCoverLookups } from "./videoAlbumCoverLookups.ts";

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
  return { lookups, state, reads, kept: () => kept };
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

test("lookups run one at a time, in the order asked", async () => {
  const { lookups, reads } = setup({ a: "A", b: "B" }, { A: "a", B: "b" });
  lookups.ask("a");
  lookups.ask("b");
  await lookups.idle();
  assert.deepEqual(reads, ["watch a", "album A", "watch b", "album B"]);
});
