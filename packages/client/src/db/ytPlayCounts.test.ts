/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { PLAY_COUNTS_MOST, PLAY_COUNT_UNSEEN_MS, type YtPlayCount } from "@wave/core";

import { openTestDatabase, type TestDatabase } from "./testDatabase.ts";
import { addPlayCounts, prunePlayCounts, selectPlayCounts } from "./ytPlayCounts.ts";

let db: TestDatabase;

beforeEach(async () => {
  db = await openTestDatabase();
});

const count = (videoId: string, views: number, seenAt: number): YtPlayCount => ({
  videoId,
  views,
  seenAt,
});

describe("YouTube play counts", () => {
  test("a count is read back by its video, and a video without one has none", () => {
    addPlayCounts(db, [count("a", 847_000_000, 100), count("b", 13_000, 100)]);
    assert.deepEqual(
      selectPlayCounts(db, ["a", "c"]),
      new Map([["a", count("a", 847_000_000, 100)]]),
    );
    assert.deepEqual(selectPlayCounts(db, []), new Map());
  });

  test("a newer count replaces an older one, and an older one doesn't replace it", () => {
    addPlayCounts(db, [count("a", 1_000, 100), count("b", 5_000, 300)]);
    addPlayCounts(db, [count("a", 2_000, 200), count("b", 4_000, 200)]);
    assert.deepEqual(
      selectPlayCounts(db, ["a", "b"]),
      new Map([
        ["a", count("a", 2_000, 200)],
        ["b", count("b", 5_000, 300)],
      ]),
    );
  });

  test("a count unseen for 60 days leaves", () => {
    addPlayCounts(db, [count("old", 1, 0), count("kept", 2, 10)]);
    prunePlayCounts(db, PLAY_COUNT_UNSEEN_MS + 5);
    assert.deepEqual([...selectPlayCounts(db, ["old", "kept"]).keys()], ["kept"]);
  });

  test("a write told to prune takes out what leaves at that time", () => {
    addPlayCounts(db, [count("old", 1, 0)]);
    addPlayCounts(db, [count("new", 2, PLAY_COUNT_UNSEEN_MS + 5)], {
      pruneAt: PLAY_COUNT_UNSEEN_MS + 5,
    });
    assert.deepEqual([...selectPlayCounts(db, ["old", "new"]).keys()], ["new"]);
  });

  test("past the most counts kept, the least recently seen leave", () => {
    const many = Array.from({ length: PLAY_COUNTS_MOST + 2 }, (_, i) => count(`v${i}`, i, i));
    addPlayCounts(db, many);
    prunePlayCounts(db, PLAY_COUNTS_MOST + 2);
    const kept = selectPlayCounts(
      db,
      many.map((entry) => entry.videoId),
    );
    assert.equal(kept.size, PLAY_COUNTS_MOST);
    assert.equal(kept.has("v0"), false);
    assert.equal(kept.has("v1"), false);
    assert.equal(kept.has("v2"), true);
  });
});
