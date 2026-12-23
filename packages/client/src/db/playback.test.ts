import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY_QUEUE, queueWrite, reduceQueue, savedQueueState } from "@wave/core";
import { sql } from "drizzle-orm";

import { loadPlayback, loadQueueSongs, savePlayback } from "./playback.ts";
import {
  migrateTestDatabase,
  openTestDatabase,
  reopenTestDatabase,
  traceQueries,
} from "./testDatabase.ts";

const state = reduceQueue(EMPTY_QUEUE, {
  type: "play",
  trackIds: ["1", "2", "3"],
  context: { kind: "songs", id: null },
}).state;

test("a skip writes the index and position, and the queue reads back moved on", async () => {
  let db = await openTestDatabase();
  savePlayback(db, queueWrite(null, { state, positionMs: 83_000 }), 1);
  const skipped = reduceQueue(state, { type: "next" }).state;
  const write = queueWrite({ state, positionMs: 83_000 }, { state: skipped, positionMs: 0 });
  const { queries } = traceQueries(db, () => savePlayback(db, write, 2));
  assert.equal(queries.length, 1);
  assert.doesNotMatch(queries[0]!.sql, /"queue"\s*=/);
  db = await reopenTestDatabase(db);
  const saved = loadPlayback(db)!;
  assert.deepEqual(savedQueueState(saved.parts), skipped);
  assert.equal(saved.positionMs, 0);
});

test("a new queue replaces the parts saved apart", async () => {
  const db = await openTestDatabase();
  const repeated = reduceQueue(state, { type: "setRepeat", mode: "all" }).state;
  savePlayback(db, queueWrite(null, { state, positionMs: 0 }), 1);
  savePlayback(db, queueWrite({ state, positionMs: 0 }, { state: repeated, positionMs: 0 }), 2);
  const added = reduceQueue(repeated, { type: "addToQueue", trackIds: ["4"] }).state;
  savePlayback(
    db,
    queueWrite({ state: repeated, positionMs: 0 }, { state: added, positionMs: 0 }),
    3,
  );
  assert.deepEqual(savedQueueState(loadPlayback(db)!.parts), added);
});

test("nothing to write runs no statement", async () => {
  const db = await openTestDatabase();
  const { queries } = traceQueries(db, () => savePlayback(db, {}, 1));
  assert.equal(queries.length, 0);
});

test("a queue an earlier Wave saved whole still resumes", async () => {
  const db = await openTestDatabase({ through: "0042_streamed_counts" });
  db.run(
    sql`INSERT INTO playback_state (id, queue, position_ms, updated_at) VALUES (1, ${JSON.stringify(state)}, 4200, 1)`,
  );
  await migrateTestDatabase(db);
  const saved = loadPlayback(db)!;
  assert.deepEqual(saved.parts, { queue: JSON.stringify(state), metadata: null, index: null });
  assert.deepEqual(savedQueueState(saved.parts), state);
  assert.equal(saved.positionMs, 4200);
});

const songRows = (...trackIds: string[]) =>
  trackIds.map((trackId) => ({ trackId, details: JSON.stringify({ id: trackId }) }));

test("a save killed at any of its writes leaves the queue before it or the one after, whole", async () => {
  const before = reduceQueue(EMPTY_QUEUE, {
    type: "play",
    trackIds: ["yt:a", "yt:b"],
    context: { kind: "songs", id: null },
  }).state;
  const after = reduceQueue(before, { type: "addToQueue", trackIds: ["yt:c"] }).state;
  const write = queueWrite(
    { state: before, positionMs: 5_000 },
    { state: after, positionMs: 9_000 },
  );
  const songs = { changed: songRows("yt:c"), gone: ["yt:old"] };
  const queueOf = (db: Awaited<ReturnType<typeof openTestDatabase>>) => {
    const saved = loadPlayback(db)!;
    return {
      state: savedQueueState(saved.parts),
      positionMs: saved.positionMs,
      songs: loadQueueSongs(db)
        .map(({ trackId }) => trackId)
        .toSorted(),
    };
  };
  // Each write of the save in turn, as the one the kill comes at.
  for (const at of [
    "INSERT ON queue_songs",
    "DELETE ON queue_songs",
    "UPDATE ON playback_state",
    null,
  ]) {
    let db = await openTestDatabase();
    savePlayback(db, queueWrite(null, { state: before, positionMs: 5_000 }), 1, {
      changed: songRows("yt:a", "yt:b", "yt:old"),
      gone: [],
    });
    const kept = queueOf(db);
    if (at !== null) {
      db.run(sql.raw(`CREATE TRIGGER killed AFTER ${at} BEGIN SELECT RAISE(ABORT, 'killed'); END`));
      assert.throws(() => savePlayback(db, write, 2, songs));
      db = await reopenTestDatabase(db);
      assert.deepEqual(queueOf(db), kept, at);
      continue;
    }
    savePlayback(db, write, 2, songs);
    db = await reopenTestDatabase(db);
    assert.deepEqual(queueOf(db), {
      state: after,
      positionMs: 9_000,
      songs: ["yt:a", "yt:b", "yt:c"],
    });
  }
});

test("a song's details are replaced by its newer ones", async () => {
  const db = await openTestDatabase();
  savePlayback(db, {}, 1, { changed: songRows("yt:a"), gone: [] });
  const newer = { trackId: "yt:a", details: JSON.stringify({ id: "yt:a", title: 'A "quote"' }) };
  savePlayback(db, {}, 2, { changed: [newer], gone: [] });
  assert.deepEqual(loadQueueSongs(db), [newer]);
});

test("the upgrade leaves the saved queue as it was", async () => {
  const db = await openTestDatabase({ through: "0098_play_removals" });
  savePlayback(db, queueWrite(null, { state, positionMs: 4_200 }), 1);
  await migrateTestDatabase(db);
  assert.deepEqual(savedQueueState(loadPlayback(db)!.parts), state);
  assert.deepEqual(loadQueueSongs(db), []);
});
