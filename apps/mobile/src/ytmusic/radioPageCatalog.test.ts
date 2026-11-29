import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOG_UNSEEN_MS, CATALOG_MOST } from "@wave/core";
import * as Effect from "effect/Effect";
import {
  createRadioPageCatalog,
  memoryRadioPageRows,
  type RadioPageRows,
} from "./radioPageCatalog.ts";
const song = {
  videoId: "v",
  title: "Song",
  artists: ["Artist"],
  album: null,
  albumId: null,
  durationMs: 1000,
  artworkUrl: null,
  explicit: false,
};
const run = Effect.runPromise;

/** [rows], noting the radios each read asks for. */
const counted = (rows: RadioPageRows) => {
  const reads: string[][] = [];
  return {
    reads,
    rows: {
      ...rows,
      read: (ids: readonly string[], after: number) => {
        reads.push([...ids]);
        return rows.read(ids, after);
      },
    } satisfies RadioPageRows,
  };
};

test("radio identity, order and continuation survive restarting and expire with the catalog", async () => {
  const rows = memoryRadioPageRows();
  let now = 1;
  const first = createRadioPageCatalog(rows, () => now);
  await run(
    first.put("song:1", { songs: [song, { ...song, videoId: "second" }], continuation: "next" }),
  );
  const restarted = createRadioPageCatalog(rows, () => now);
  assert.deepEqual(
    (await run(restarted.get("song:1")))?.songs.map((song) => song.videoId),
    ["v", "second"],
  );
  assert.equal((await run(restarted.get("song:1")))?.continuation, "next");
  assert.equal(await run(restarted.get("song:2")), null);
  now += CATALOG_UNSEEN_MS;
  assert.equal(await run(restarted.get("song:1")), null);
});

test("the ordered radio cache bounds its songs, leaves out music videos and ignores corrupt rows", async () => {
  const rows = memoryRadioPageRows();
  await rows.write({ id: "song:1", at: Date.now(), count: 1, page: "{broken" });
  const cache = createRadioPageCatalog(rows);
  assert.equal(await run(cache.get("song:1")), null);
  await run(
    cache.put("old", {
      songs: Array.from({ length: CATALOG_MOST }, (_, i) => ({ ...song, videoId: String(i) })),
      continuation: null,
    }),
  );
  await run(cache.put("new", { songs: [song, { ...song, video: true }], continuation: null }));
  assert.equal((await run(cache.get("old")))?.songs.length, CATALOG_MOST - 1);
  assert.equal((await run(cache.get("old")))?.songs.at(-1)?.videoId, String(CATALOG_MOST - 2));
  assert.deepEqual((await run(cache.get("new")))?.songs, [song]);
  await run(cache.put("newer", { songs: [song], continuation: null }));
  assert.equal((await run(cache.get("song:1")))?.songs, undefined);
});

test("mix freshness uses the persisted radio timestamp and expires at seven days", async () => {
  let now = 100;
  const rows = memoryRadioPageRows();
  const cache = createRadioPageCatalog(rows, () => now);
  const page = { songs: [song], continuation: "next" };
  await run(cache.put("artist:a", page));
  now += 7 * 86400000 - 1;
  const restarted = createRadioPageCatalog(rows, () => now);
  assert.deepEqual(await run(restarted.getFresh("artist:a")), page);
  now++;
  assert.equal(await run(restarted.getFresh("artist:a")), null);
  assert.deepEqual(
    await run(restarted.get("artist:a")),
    page,
    "older radios remain available offline",
  );
});

test("a read waits for the saves before it", async () => {
  const cache = createRadioPageCatalog(memoryRadioPageRows());
  void run(cache.put("b", { songs: [song], continuation: null }));
  assert.equal((await run(cache.getFresh("b")))?.songs.length, 1);
});

test("a lookup reads only its own radios, all of them in one read", async () => {
  const { rows, reads } = counted(memoryRadioPageRows());
  const cache = createRadioPageCatalog(rows);
  for (const id of ["a", "b", "c"]) await run(cache.put(id, { songs: [song], continuation: null }));
  reads.length = 0;
  const pages = await run(cache.getMany(["a", "c", "missing"]));
  assert.deepEqual([...pages.keys()].sort(), ["a", "c"]);
  assert.deepEqual(reads, [["a", "c", "missing"]]);
  assert.equal((await run(cache.getFreshMany([]))).size, 0);
  assert.equal(reads.length, 1, "no radios, no read");
});

test("rows that can't be read are an empty cache, and a failed save fails nothing", async () => {
  const broken: RadioPageRows = {
    read: () => Promise.reject(new Error("closed")),
    write: () => Promise.reject(new Error("closed")),
    index: () => Promise.reject(new Error("closed")),
    remove: () => Promise.reject(new Error("closed")),
  };
  const cache = createRadioPageCatalog(broken);
  await run(cache.put("a", { songs: [song], continuation: null }));
  assert.equal(await run(cache.get("a")), null);
});
