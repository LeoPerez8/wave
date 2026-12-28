import assert from "node:assert/strict";
import { test } from "node:test";
import { expiredArtwork } from "./index.ts";

const day = 86400000;
const shared = "a".repeat(40);
const old = "b".repeat(40);
const path = (id: string) => "content://dev.leoperez.wave.artwork/" + id;

test("one kept alias protects all sizes and keys, unused images expire after seven or thirty days", () => {
  const saved = "c".repeat(40);
  const ages = { [shared]: day, [old]: day, recent: 35 * day, queued: 32 * day, [saved]: 20 * day };
  const entries = new Map([
    ["u:other", path(shared)],
    ["v:star", path(shared)],
    ["u:old", path(old)],
    ["v:recent", path(saved)],
  ]);
  assert.deepEqual(expiredArtwork(40 * day, ages, entries, new Set(["v:star"]), new Set()), {
    covers: [old, "queued"],
    keys: ["u:old"],
  });
});
