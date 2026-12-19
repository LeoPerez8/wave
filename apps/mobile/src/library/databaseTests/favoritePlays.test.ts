/**
 * Favorites' Last played (#2406): the store keeps the play read's last result and reads the
 * history again only once it changed what the result says: a counted play ended, plays were
 * imported, or plays were pulled from the Wave account. A play still going on, or one that ended
 * uncounted, reads nothing from the history. Opening Favorites draws the kept result at once
 * (`keptFavoritePlays`), even while a fresh read is due, and after an app start with Last played
 * saved the read has already run as startup's background work (`warmFavoritePlays`).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import type { PlayEvent } from "@wave/core";
import { sql } from "drizzle-orm";
import { recordPlay } from "@wave/client/db/playHistory";
import { addTrack, openTestDatabase, traceQueries } from "@wave/client/testing";

import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";
import { warmFavoritePlays } from "../favoritePlaysWarmUp.ts";

const ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));

const play = (trackId: number, startedAt: number, counted: boolean): PlayEvent => ({
  trackId: String(trackId),
  context: null,
  startedAt,
  listenedMs: counted ? 180_000 : 5_000,
  durationMs: 180_000,
  endReason: counted ? "completed" : "skipped",
  counted,
  source: "phone",
});

const setUp = async () => {
  const db = await openTestDatabase();
  const veridis = addTrack(db, { title: "Veridis Quo" });
  const digital = addTrack(db, { title: "Digital Love" });
  recordPlay(db, play(veridis, 1_000, true));
  const store = await loadLibraryStore(ROOT, db);
  /** When [id] last played, by the store's read, and whether that read went to the history. */
  const lastPlayed = (id: number) => {
    const read = traceQueries(db, () => Effect.runSync(store.favoritePlays));
    return {
      at: read.result.byTrack.get(id),
      readHistory: read.queries.some((query) => /play_events/.test(query.sql)),
    };
  };
  return { db, store, veridis, digital, lastPlayed };
};

test("nothing is kept before the first read, and the first read reads the history", async () => {
  const { store, veridis, lastPlayed } = await setUp();
  assert.equal(store.keptFavoritePlays(), undefined);
  assert.deepEqual(lastPlayed(veridis), { at: 1_000, readHistory: true });
  assert.equal(store.keptFavoritePlays()?.byTrack.get(veridis), 1_000);
});

test("a play going on, or one ending uncounted, keeps the read; a counted play's end reads it again", async () => {
  const { store, digital, lastPlayed } = await setUp();
  lastPlayed(digital);
  const going = play(digital, 2_000, false);
  const id = Effect.runSync(store.recordPlay(going));
  Effect.runSync(store.updatePlay(id, { ...going, listenedMs: 60_000, counted: true }));
  assert.deepEqual(lastPlayed(digital), { at: undefined, readHistory: false });
  Effect.runSync(store.endPlay(id, play(digital, 2_000, true)));
  // The kept result stays the last known one until the fresh read.
  assert.equal(store.keptFavoritePlays()?.byTrack.get(digital), undefined);
  assert.deepEqual(lastPlayed(digital), { at: 2_000, readHistory: true });
  assert.equal(store.keptFavoritePlays()?.byTrack.get(digital), 2_000);

  const skipped = play(digital, 3_000, false);
  Effect.runSync(store.endPlay(Effect.runSync(store.recordPlay(skipped)), skipped));
  assert.deepEqual(lastPlayed(digital), { at: 2_000, readHistory: false });
});

test("imported plays and plays pulled from the Wave account read the history again", async () => {
  const { db, store, digital, lastPlayed } = await setUp();
  lastPlayed(digital);
  Effect.runSync(store.saveImportedPlays([{ trackId: digital, startedAt: 4_000 }]));
  assert.deepEqual(lastPlayed(digital), { at: 4_000, readHistory: true });

  // A sync writes the pulled plays itself, then tells the store.
  recordPlay(db, play(digital, 5_000, true));
  assert.deepEqual(lastPlayed(digital), { at: 4_000, readHistory: false });
  Effect.runSync(store.playsWrittenElsewhere);
  assert.deepEqual(lastPlayed(digital), { at: 5_000, readHistory: true });
});

test("a song downloaded from YT Music shows its streamed plays without reading the history again", async () => {
  const { db, store, lastPlayed } = await setUp();
  const streamedAt = 6_000;
  db.run(
    sql`INSERT INTO play_events (video_id, started_at, listened_ms, duration_ms, end_reason, counted, source)
      VALUES ('crush', ${streamedAt}, 180000, 180000, 'completed', 1, 'phone')`,
  );
  Effect.runSync(store.playsWrittenElsewhere);
  lastPlayed(0);
  const crush = addTrack(db, { title: "Instant Crush" });
  db.run(sql`UPDATE tracks SET video_id = 'crush' WHERE id = ${crush}`);
  const read = traceQueries(db, () => Effect.runSync(store.favoritePlays));
  assert.equal(read.result.byTrack.get(crush), streamedAt);
  assert.ok(!read.queries.some((query) => /play_events/.test(query.sql)));
});

test("after an app start, the play read runs ahead only when Favorites' saved sort is Last played", async () => {
  for (const [key, warmed] of [
    ["lastPlayed", true],
    ["added", false],
    ["starred", false],
  ] as const) {
    const { store, veridis } = await setUp();
    const warmUp = warmFavoritePlays({ key, descending: true }, () =>
      Effect.runPromise(store.favoritePlays),
    );
    await warmUp;
    assert.equal(warmUp !== null, warmed, key);
    assert.equal(store.keptFavoritePlays()?.byTrack.get(veridis), warmed ? 1_000 : undefined, key);
  }
});

test("a warm-up read that fails leaves Favorites to read when opened", async () => {
  const warmUp = warmFavoritePlays({ key: "lastPlayed", descending: true }, () =>
    Promise.reject(new Error("closed")),
  );
  await assert.doesNotReject(warmUp ?? Promise.resolve());
});
