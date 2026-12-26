import assert from "node:assert/strict";
import { test } from "node:test";
import type { FixProblem } from "@wave/core";
import { eq } from "drizzle-orm";

import {
  countAutoFixed,
  keepFailedFix,
  keepFixAttempts,
  selectAutoFixSongs,
} from "./fixAttempts.ts";
import { recordPlay } from "./playHistory.ts";
import { fixAttempts, tracks } from "./schema.ts";
import {
  addTrack,
  migrateTestDatabase,
  openTestDatabase,
  type TestDatabase,
} from "./testDatabase.ts";

const pathOf = (db: TestDatabase, id: number): string =>
  db.select({ path: tracks.path }).from(tracks).where(eq(tracks.id, id)).get()!.path!;

const looked = (problem: FixProblem, at: number, rules = 1) => ({ problem, at, rules });

const attemptsOf = (db: TestDatabase, id: number) => selectAutoFixSongs(db, [id])[0]?.attempts;

test("an attempt is kept per file and problem, and goes with its file", async () => {
  const db = await openTestDatabase();
  const one = addTrack(db, { title: "Airbag", artist: "Radiohead" });
  const two = addTrack(db, { title: "Teardrop", artist: "Massive Attack" });
  keepFixAttempts(db, {
    path: pathOf(db, one),
    attempts: [looked("lyrics", 10), looked("cover", 10)],
  });
  keepFixAttempts(db, { path: pathOf(db, one), attempts: [looked("lyrics", 20)] });
  keepFixAttempts(db, { path: "/Music/gone.mp3", attempts: [looked("lyrics", 20)] });
  assert.deepEqual(
    selectAutoFixSongs(db).map(({ id, attempts }) => [id, attempts]),
    [
      [one, [looked("lyrics", 20), looked("cover", 10)]],
      [two, []],
    ],
  );
  db.delete(tracks).where(eq(tracks.id, one)).run();
  assert.equal(db.select().from(fixAttempts).all().length, 0);
});

test("a narrower search never replaces a wider one, nor forgets what Wave filled", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Airbag", artist: "Radiohead" });
  const path = pathOf(db, id);
  keepFixAttempts(db, { path, attempts: [looked("place", 10)], autoFilled: ["place"] });
  keepFixAttempts(db, { path, attempts: [looked("place", 20, 0)] });
  assert.deepEqual(attemptsOf(db, id), [looked("place", 10)]);
  assert.equal(countAutoFixed(db, 9), 1);
  keepFixAttempts(db, { path, attempts: [looked("place", 30, 2)] });
  assert.deepEqual(attemptsOf(db, id), [looked("place", 30, 2)]);
  assert.equal(countAutoFixed(db, 9), 1);
});

test("a failure is kept beside the last lookup, until the next one", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Airbag", artist: "Radiohead" });
  const path = pathOf(db, id);
  keepFixAttempts(db, { path, attempts: [looked("lyrics", 10)] });
  keepFailedFix(db, { path, problems: ["lyrics", "cover"], at: 20 });
  assert.deepEqual(attemptsOf(db, id), [
    { ...looked("cover", 20, 0), failedAt: 20 },
    { ...looked("lyrics", 10), failedAt: 20 },
  ]);
  assert.equal(countAutoFixed(db, 0), 0);
  keepFixAttempts(db, { path, attempts: [looked("lyrics", 30), looked("cover", 30)] });
  assert.deepEqual(attemptsOf(db, id), [looked("cover", 30), looked("lyrics", 30)]);
});

test("a narrower search doesn't settle what a wider one failed at", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Airbag", artist: "Radiohead" });
  const path = pathOf(db, id);
  keepFixAttempts(db, { path, attempts: [looked("lyrics", 10)] });
  keepFailedFix(db, { path, problems: ["lyrics"], at: 20 });
  keepFixAttempts(db, { path, attempts: [looked("lyrics", 30, 0)] });
  assert.deepEqual(attemptsOf(db, id), [{ ...looked("lyrics", 10), failedAt: 20 }]);
});

test("a song Wave fixed counts once, however many problems it filled", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Airbag", artist: "Radiohead" });
  const path = pathOf(db, id);
  assert.equal(countAutoFixed(db, 0), 0);
  keepFixAttempts(db, {
    path,
    attempts: [looked("lyrics", 10), looked("genre", 10)],
    autoFilled: ["lyrics", "genre"],
  });
  assert.equal(countAutoFixed(db, 0), 1);
  assert.equal(countAutoFixed(db, 10), 0);
});

test("a song's counted plays come with it", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Airbag", artist: "Radiohead" });
  for (const at of [1000, 2000])
    recordPlay(db, {
      trackId: String(id),
      startedAt: at,
      durationMs: 180_000,
      listenedMs: 180_000,
      counted: true,
      endReason: "completed",
      source: "phone",
      context: { kind: "allSongs", id: null },
    });
  assert.equal(selectAutoFixSongs(db)[0]?.plays, 2);
});

test("a Library from before attempts upgrades with its songs and none looked up", async () => {
  const db = await openTestDatabase({ through: "0112_split_artist_lists" });
  const id = addTrack(db, { title: "Airbag", artist: "Radiohead", genre: "Rock" });
  await migrateTestDatabase(db);
  const [song] = selectAutoFixSongs(db);
  assert.deepEqual([song?.id, song?.genre, song?.attempts], [id, "Rock", []]);
  assert.equal(song?.genreChange, null);
});
