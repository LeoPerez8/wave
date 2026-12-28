/**
 * Favorites' Last played (#2406): the store keeps the play read's last result and reads the
 * history again only once it changed what the result says: a counted play ended, plays were
 * imported, or plays were pulled from the Wave account. A play still going on, or one that ended
 * uncounted, reads nothing from the history. Opening Favorites draws the kept result at once
 * (`keptFavoritePlays`), even while a fresh read is due, and with Last played saved the read
 * runs ahead on a free turn, after an app start and after each change that makes it due
 * (`keepFavoritePlaysAhead`), so the next open draws the current order.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import type { PlayEvent, SongSortKey } from "@wave/core";
import { sql } from "drizzle-orm";
import { recordPlay } from "@wave/client/db/playHistory";
import { addTrack, openTestDatabase, traceQueries } from "@wave/client/testing";

import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";
import { keepFavoritePlaysAhead } from "../favoritePlaysWarmUp.ts";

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

/** Favorites' read ahead over [store], its free turns run when [turns] is drained. */
const readAhead = (store: Awaited<ReturnType<typeof setUp>>["store"], saved: SongSortKey) => {
  const turns: (() => void)[] = [];
  let reads = 0;
  const stop = keepFavoritePlaysAhead({
    saved: () => ({ key: saved, descending: true }),
    read: () => {
      reads++;
      return Effect.runPromise(store.favoritePlays);
    },
    onChanged: store.onCountedPlaysChanged,
    later: (run) => {
      turns.push(run);
      return () => turns.splice(turns.indexOf(run), 1);
    },
  });
  const freeTurns = async () => {
    for (const run of turns.splice(0)) run();
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { turns, stop, freeTurns, reads: () => reads };
};

test("with Last played saved, a counted play ended elsewhere is read ahead of the next open", async () => {
  const { store, veridis, digital } = await setUp();
  const ahead = readAhead(store, "lastPlayed");
  await ahead.freeTurns();
  assert.equal(store.keptFavoritePlays()?.byTrack.get(veridis), 1_000);

  // Plays ended with Favorites closed: one read on a free turn, before Favorites opens.
  for (const startedAt of [2_000, 2_500]) {
    const counted = play(digital, startedAt, true);
    Effect.runSync(store.endPlay(Effect.runSync(store.recordPlay(counted)), counted));
  }
  assert.equal(ahead.turns.length, 1);
  assert.equal(store.keptFavoritePlays()?.byTrack.get(digital), undefined);
  await ahead.freeTurns();
  assert.equal(store.keptFavoritePlays()?.byTrack.get(digital), 2_500);

  // Plays imported or pulled are read ahead the same way.
  Effect.runSync(store.saveImportedPlays([{ trackId: veridis, startedAt: 3_000 }]));
  await ahead.freeTurns();
  assert.equal(store.keptFavoritePlays()?.byTrack.get(veridis), 3_000);

  ahead.stop();
  const later = play(digital, 4_000, true);
  Effect.runSync(store.endPlay(Effect.runSync(store.recordPlay(later)), later));
  assert.equal(ahead.turns.length, 0);
});

test("with another sort saved, nothing is read, at the start or after a counted play", async () => {
  for (const key of ["added", "starred"] as const) {
    const { store, digital } = await setUp();
    const ahead = readAhead(store, key);
    await ahead.freeTurns();
    const counted = play(digital, 2_000, true);
    Effect.runSync(store.endPlay(Effect.runSync(store.recordPlay(counted)), counted));
    await ahead.freeTurns();
    assert.equal(ahead.reads(), 0, key);
    assert.equal(store.keptFavoritePlays(), undefined, key);
    ahead.stop();
  }
});

test("a read ahead that fails leaves Favorites to read when opened", async () => {
  const turns: (() => void)[] = [];
  keepFavoritePlaysAhead({
    saved: () => ({ key: "lastPlayed", descending: true }),
    read: () => Promise.reject(new Error("closed")),
    onChanged: () => () => {},
    later: (run) => {
      turns.push(run);
      return () => {};
    },
  });
  assert.doesNotThrow(() => turns.splice(0).forEach((run) => run()));
  await new Promise((resolve) => setImmediate(resolve));
});

test("songs put back to one after a replacement read Favorites' plays again", async () => {
  const { db, store, veridis, digital, lastPlayed } = await setUp();
  recordPlay(db, play(digital, 7_000, true));
  lastPlayed(veridis);
  const pathOf = (id: number) =>
    db.get<{ path: string }>(sql`SELECT path FROM tracks WHERE id = ${id}`)!.path;
  const checked = (id: number) => ({ id, path: pathOf(id), favorite: false, playlists: [] });
  const fixed = Effect.runSync(
    store.fixReplacementDuplicate({
      keep: checked(veridis),
      drop: checked(digital),
      path: pathOf(veridis),
      deleted: pathOf(digital),
      merge: { star: false, movePlays: true, repoint: [], remove: [] },
    }),
  );
  assert.equal(fixed, true);
  assert.deepEqual(lastPlayed(veridis), { at: 7_000, readHistory: true });
});

test("removing a play and Undo read when favorites last played again; removing nothing doesn't", async () => {
  const { store, digital, lastPlayed } = await setUp();
  const counted = play(digital, 2_000, true);
  const id = Effect.runSync(store.recordPlay(counted));
  Effect.runSync(store.endPlay(id, counted));
  assert.deepEqual(lastPlayed(digital), { at: 2_000, readHistory: true });
  assert.deepEqual(Effect.runSync(store.removePlays([id])).plays, [id]);
  assert.deepEqual(lastPlayed(digital), { at: undefined, readHistory: true });
  assert.deepEqual(Effect.runSync(store.removePlays([id])).plays, []);
  assert.deepEqual(lastPlayed(digital), { at: undefined, readHistory: false });
  Effect.runSync(store.restorePlays([id]));
  assert.deepEqual(lastPlayed(digital), { at: 2_000, readHistory: true });
});
