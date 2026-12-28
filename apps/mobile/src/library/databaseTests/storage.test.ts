import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { normalizeTrack } from "@wave/core";
import { localStoragePage } from "@wave/client/db/localStorage";
import { createPlaylist } from "@wave/client/db/playlists";
import {
  addHistory,
  traceQueriesAsync,
  addMissingSong,
  addTrack,
  closeTestDatabase,
  openTestDatabase,
} from "@wave/client/testing";
import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";
import { runTestSync } from "../../lib/steppedTesting.ts";

test("Storage counts each file once through download, rescan and deletion", async () => {
  const db = await openTestDatabase();
  try {
    addMissingSong(db, { title: "Away" });
    const copy = addTrack(db, { title: "Copied" });
    const entry = { source: "library" as const, trackId: copy };
    createPlaylist(db, "First", [entry], 0);
    createPlaylist(db, "Second", [entry], 0);
    const store = await loadLibraryStore(
      fileURLToPath(new URL("../../../../../", import.meta.url)),
      db,
      { offThreadReads: true },
    );
    const read = () => Effect.runPromise(store.localStorageUsage);
    assert.deepEqual(await read(), { count: 1, bytes: 1000 });
    const download = {
      ...normalizeTrack({
        path: "/Wave/Song.m4a",
        title: "Song",
        artist: "Artist",
        album: "Album",
        durationMs: 180000,
      }),
      sizeBytes: 2000,
      modifiedAt: 1,
      sampleRate: null,
      bitrateKbps: null,
      artworkHash: null,
      hasLyrics: false,
      explicit: "unknown" as const,
      videoId: "video",
    };
    const saved = runTestSync(store.saveBatch([download], []));
    assert.deepEqual(await read(), { count: 2, bytes: 3000 });
    runTestSync(store.saveBatch([{ ...download, sizeBytes: 4000, modifiedAt: 2 }], []));
    assert.deepEqual(await read(), { count: 2, bytes: 5000 });
    db.run(sql`UPDATE tracks SET path = NULL WHERE id = ${copy}`);
    assert.deepEqual(await read(), { count: 1, bytes: 4000 });
    db.run(sql`UPDATE tracks SET path = '/Music/back.mp3', size_bytes = 800 WHERE id = ${copy}`);
    assert.deepEqual(await read(), { count: 2, bytes: 4800 });
    runTestSync(store.removeSongs([copy, ...saved.trackIds]));
    assert.deepEqual(await read(), { count: 0, bytes: 0 });
  } finally {
    closeTestDatabase(db);
  }
});

test("Storage resumes interrupted pages and never scans tracks on refresh", async () => {
  const db = await openTestDatabase();
  try {
    addHistory(db, { artist: "Large", tracks: 2050, plays: 0 });
    const store = await loadLibraryStore(
      fileURLToPath(new URL("../../../../../", import.meta.url)),
      db,
      { offThreadReads: true },
    );
    const read = () => traceQueriesAsync(db, () => Effect.runPromise(store.localStorageUsage));
    const interrupted = await traceQueriesAsync(db, async () => {
      const controller = new AbortController();
      const pending = Effect.runPromise(store.localStorageUsage, { signal: controller.signal });
      controller.abort();
      await assert.rejects(pending);
    });
    const started = interrupted.queries.flatMap((query) => query.plan);
    assert.equal(started.filter((step) => /SEARCH tracks\b/i.test(step)).length, 1);
    const first = await read();
    assert.deepEqual(first.result, { count: 2050, bytes: 2050000 });
    const plans = first.queries.flatMap((query) => query.plan);
    // 2,050 files take five 512-file pages, including the one already committed.
    assert.equal(plans.filter((step) => /SEARCH tracks\b/i.test(step)).length, 4);
    assert.ok(![...started, ...plans].some((step) => /SCAN tracks\b/i.test(step)));
    addTrack(db, { title: "Downloaded" });
    const refresh = await read();
    assert.deepEqual(refresh.result, { count: 2051, bytes: 2051000 });
    assert.ok(
      !refresh.queries.some((query) => query.plan.some((step) => /\btracks\b/i.test(step))),
    );
  } finally {
    closeTestDatabase(db);
  }
});

test("file changes between storage pages count once on either side of the cursor", async () => {
  const db = await openTestDatabase();
  try {
    const first = addTrack(db, { title: "First" });
    addHistory(db, { artist: "Large", tracks: 2050, plays: 0 });
    const last = addTrack(db, { title: "Last" });
    assert.equal(localStoragePage(db), null);
    db.run(sql`UPDATE tracks SET size_bytes = 3000 WHERE id IN (${first}, ${last})`);
    addTrack(db, { title: "New" });
    let usage = localStoragePage(db);
    while (usage === null) usage = localStoragePage(db);
    assert.deepEqual(usage, { count: 2053, bytes: 2057000 });
  } finally {
    closeTestDatabase(db);
  }
});
