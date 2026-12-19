import { artistPlayTotals, finishSteps, type PlayEvent, type SongPlayTotals } from "@wave/core";
import { eq, sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { test } from "node:test";

import { creditSplits, relinkCredits } from "./credits.ts";
import { keptTotalsSettled, keptTotalsSteps } from "./keptPlayTotals.ts";
import { homeSections, recordPlay } from "./playHistory.ts";
import { removeTracks } from "./save.ts";
import * as schema from "./schema.ts";
import { creditedPlayTotals, songPlayTotals } from "./stats.ts";
import {
  addTrack,
  libraryRow,
  migrateTestDatabase,
  openTestDatabase,
  type TestDatabase,
} from "./testDatabase.ts";

const play = (trackId: number, startedAt: number): PlayEvent => ({
  trackId: String(trackId),
  context: null,
  startedAt,
  listenedMs: 180_000,
  durationMs: 180_000,
  endReason: "completed",
  counted: true,
  source: "phone",
});

const allTime = { from: null, to: 100_000 };

/** Adds a song and files it under its artists, as a scan's end does. */
const addSong = (db: TestDatabase, title: string, album = "Paper Moon"): number => {
  const id = addTrack(db, { title, artist: "Paper Kites", album });
  relinkCredits(db, creditSplits());
  return id;
};

/** Deletes the song with its file, as the Library does, pruning what it leaves empty. */
const deleteSong = (db: TestDatabase, id: number): void => {
  const path = db.select().from(schema.tracks).where(eq(schema.tracks.id, id)).get()?.path;
  removeTracks(db, creditSplits(), [path ?? ""]);
};

const titleOf = (db: TestDatabase, song: SongPlayTotals["song"]) =>
  song.kind === "library"
    ? db.select().from(schema.tracks).where(eq(schema.tracks.id, song.id)).get()?.title
    : song.videoId;

/** Home's Most played, Stats' songs and Stats' artists, each as [name, counted plays]. */
const rankings = (db: TestDatabase) => ({
  home: homeSections(db)
    .mostPlayed.map(libraryRow)
    .map((row) => [row.title, row.playCount]),
  songs: songPlayTotals(db, allTime)
    .map((song) => [titleOf(db, song.song), song.countedPlays])
    .toSorted(),
  artists: artistPlayTotals(creditedPlayTotals(db, allTime)).map((artist) => [
    artist.sortKey,
    artist.countedPlays,
  ]),
});

/** Every Library-wide deleted and re-downloaded song: played 3 times, deleted, downloaded again. */
const redownloaded = (db: TestDatabase) => {
  const song = addSong(db, "Low Tide");
  for (const at of [1_000, 2_000, 3_000]) recordPlay(db, play(song, at));
  const kept = addSong(db, "Night Bus");
  for (const at of [4_000, 5_000]) recordPlay(db, play(kept, at));
  deleteSong(db, song);
  const again = addSong(db, "Low Tide");
  recordPlay(db, play(again, 6_000));
  return again;
};

const expected = {
  home: [
    ["Low Tide", 4],
    ["Night Bus", 2],
  ],
  songs: [
    ["Low Tide", 4],
    ["Night Bus", 2],
  ],
  artists: [["paper kites", 6]],
};

test("a song downloaded again gets back the plays it had before it was deleted", async () => {
  const db = await openTestDatabase();
  redownloaded(db);

  assert.deepEqual(rankings(db), expected);
  finishSteps(keptTotalsSteps(db));
  assert.ok(keptTotalsSettled(db));
  assert.deepEqual(rankings(db), expected);
});

test("updating Wave gives songs downloaded again before it their earlier plays back", async () => {
  const db = await openTestDatabase({ through: "0085_left_credits" });
  redownloaded(db);

  await migrateTestDatabase(db);
  await migrateTestDatabase(db);

  assert.deepEqual(rankings(db), expected);
  finishSteps(keptTotalsSteps(db));
  assert.ok(keptTotalsSettled(db));
  assert.deepEqual(rankings(db), expected);
});

test("a deleted song's plays wait for a song with its recording key, not one with its title", async () => {
  const db = await openTestDatabase();
  const song = addSong(db, "Low Tide");
  for (const at of [1_000, 2_000]) recordPlay(db, play(song, at));
  deleteSong(db, song);
  // Another recording: the same title on another album.
  const live = addSong(db, "Low Tide", "Live at the Pier");
  recordPlay(db, play(live, 3_000));

  assert.deepEqual(rankings(db), {
    home: [["Low Tide", 1]],
    songs: [["Low Tide", 1]],
    artists: [["paper kites", 3]],
  });

  // The studio recording comes back.
  addSong(db, "Low Tide");
  assert.deepEqual(rankings(db).songs, [
    ["Low Tide", 1],
    ["Low Tide", 2],
  ]);
});

test("deleting one copy of a song gives its plays to the copy that stays", async () => {
  const db = await openTestDatabase();
  const copy = addSong(db, "Low Tide");
  for (const at of [1_000, 2_000]) recordPlay(db, play(copy, at));
  // The same recording again in another file, as a second download leaves it.
  const other = addTrack(db, { title: "Low Tide", artist: "Paper Kites", album: "paper moon" });
  recordPlay(db, play(other, 3_000));
  relinkCredits(db, creditSplits());

  deleteSong(db, copy);

  assert.deepEqual(rankings(db), {
    home: [["Low Tide", 3]],
    songs: [["Low Tide", 3]],
    artists: [["paper kites", 3]],
  });
});

test("the triggers giving deleted songs' plays back look rows up by index", async () => {
  const db = await openTestDatabase();
  const triggers = db.all<{ name: string; body: string }>(
    sql`SELECT name, sql AS body FROM sqlite_master WHERE type = 'trigger'
      AND name IN ('park_song', 'restore_song', 'restore_song_key')`,
  );
  assert.equal(triggers.length, 3);
  for (const { name, body } of triggers) {
    const when = /\bWHEN\b([\s\S]*?)\bBEGIN\b/.exec(body)?.[1];
    const statements = [
      ...(when === undefined ? [] : [`SELECT ${when}`]),
      ...(/\bBEGIN\b([\s\S]*)\bEND\b/.exec(body)?.[1] ?? "")
        .split(";")
        .map((statement) => statement.trim())
        .filter((statement) => statement !== ""),
    ];
    for (const statement of statements) {
      const plain = statement.replace(/\b(new|old)\.\w+/g, "1");
      const plan = db
        .all<{ detail: string }>(sql.raw(`EXPLAIN QUERY PLAN ${plain}`))
        .map((row) => row.detail)
        .join(" | ");
      assert.doesNotMatch(plan, /\bSCAN (?!CONSTANT ROW)/, `${name}: ${plan}`);
    }
  }
});
