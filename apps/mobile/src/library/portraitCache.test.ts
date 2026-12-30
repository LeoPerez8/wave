import assert from "node:assert/strict";
import { test } from "node:test";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const disk = {
  data: JSON.stringify([
    ["cached", "https://image/cached", Date.now() + 60000],
    ["expired", "https://image/expired", 1],
    ["bad", "file:///private", Date.now() + 60000],
  ]),
  reads: 0,
};
Object.assign(globalThis, { __portraitDisk: disk });
const [cache] = await loadWithStubs<[typeof import("./portraitCache.ts")]>(
  [import.meta.resolve("./portraitCache.ts")],
  {
    "expo-sqlite/kv-store": stubModule(`
    const disk = globalThis.__portraitDisk;
    export const Storage = {
      getItem: async () => { disk.reads++; return disk.data; },
      setItem: async (_, value) => { disk.data = value; },
      removeItem: async () => { disk.data = null; }
    };
  `),
  },
);

test("portrait restores share one read, skip invalid addresses and expire", async () => {
  await Promise.all([cache.restorePortraits(), cache.restorePortraits()]);
  assert.equal(disk.reads, 1);
  assert.equal(cache.portraitCount.get(), 1);
  assert.equal(cache.knownPortrait("cached"), "https://image/cached");
  assert.equal(cache.knownPortrait("bad"), undefined);
  assert.equal(cache.knownPortrait("expired"), undefined);
});

test("the last 128 portraits persist and Clear also rejects late answers", async () => {
  for (let i = 0; i < 130; i++) cache.portraitWriter(String(i))("https://image/" + i);
  await new Promise((resolve) => setTimeout(resolve, 550));
  assert.equal(JSON.parse(disk.data).length, 128);
  assert.equal(cache.knownPortrait("1"), undefined);
  assert.equal(cache.knownPortrait("129"), "https://image/129");
  const late = cache.portraitWriter("late");
  await cache.forgetPortraits();
  late("https://image/late");
  assert.equal(disk.data, null);
  assert.equal(cache.portraitCount.get(), 0);
  assert.equal(cache.knownPortrait("129"), undefined);
  assert.equal(cache.knownPortrait("late"), undefined);
});
