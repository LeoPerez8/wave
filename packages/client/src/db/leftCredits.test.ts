import {
  albumKey,
  albumPlayTotals,
  artistPlayTotals,
  UNKNOWN_ALBUM,
  type PlayEvent,
} from "@wave/core";
import { eq, sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { test } from "node:test";

import { creditSplits, relinkCredits } from "./credits.ts";
import { recordPlay } from "./playHistory.ts";
import { removeTracks } from "./save.ts";
import * as schema from "./schema.ts";
import { keptTotalsSettled, settleKeptTotals } from "./keptPlayTotals.ts";
import { creditedPlayTotals } from "./stats.ts";
import {
  addTrack,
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

const ranking = (db: TestDatabase) =>
  artistPlayTotals(creditedPlayTotals(db, { from: null, to: 100_000 }))
    .map((artist) => [artist.sortKey, artist.countedPlays])
    .toSorted();

/** Adds a song and files it under its artists, as a scan's end does. */
const addSong = (db: TestDatabase, title: string, artist: string): number => {
  const id = addTrack(db, { title, artist, album: title });
  relinkCredits(db, creditSplits());
  return id;
};

/** Deletes the song with its file, as the Library does, pruning what it leaves empty. */
const deleteSong = (db: TestDatabase, id: number): void => {
  const path = db.select().from(schema.tracks).where(eq(schema.tracks.id, id)).get()?.path;
  removeTracks(db, creditSplits(), [path ?? ""]);
};

/**
 * A phone on the Wave before the fix: a collaboration of two artists played three times, then
 * deleted with both artists' last songs, which took its kept credits with them.
 */
const oldPhone = async () => {
  const db = await openTestDatabase({ through: "0084_stream_history" });
  const song = addSong(db, "Low Tide", "Paper Kites & Moth Lane");
  for (const at of [1_000, 2_000, 3_000]) recordPlay(db, play(song, at));
  const other = addSong(db, "Elsewhere", "Glass Owl");
  recordPlay(db, play(other, 4_000));
  deleteSong(db, song);
  return db;
};

test("upgrading gives a deleted song's plays back to its artists already back in the Library", async () => {
  const db = await oldPhone();
  // Downloaded again before the upgrade: new songs and new artists, the old plays credit none.
  addSong(db, "Low Tide", "Paper Kites");
  addSong(db, "Night Bus", "Moth Lane");
  assert.deepEqual(ranking(db), [["glass owl", 1]]);

  await migrateTestDatabase(db);
  await migrateTestDatabase(db);

  assert.deepEqual(ranking(db), [
    ["glass owl", 1],
    ["moth lane", 3],
    ["paper kites", 3],
  ]);
});

test("upgrading keeps a deleted song's artist, as the Library named it, for when it comes back", async () => {
  const db = await oldPhone();
  await migrateTestDatabase(db);
  assert.deepEqual(ranking(db), [["glass owl", 1]]);

  // Downloaded again: neither artist has a song of its own, so the credit is one artist again.
  addSong(db, "Low Tide", "Paper Kites & Moth Lane");

  assert.deepEqual(ranking(db), [
    ["glass owl", 1],
    ["paper kites & moth lane", 3],
  ]);
});

test("upgrading gives a deleted song's plays back to its album downloaded again", async () => {
  const db = await openTestDatabase({ through: "0084_stream_history" });
  const song = addSong(db, "Low Tide", "Paper Kites");
  for (const at of [1_000, 2_000]) recordPlay(db, play(song, at));
  deleteSong(db, song);
  const again = addSong(db, "Low Tide", "Paper Kites");
  recordPlay(db, play(again, 3_000));

  await migrateTestDatabase(db);

  assert.deepEqual(
    albumPlayTotals(creditedPlayTotals(db, { from: null, to: 100_000 })).map((album) => [
      album.sortKey,
      album.countedPlays,
    ]),
    [["low tide", 3]],
  );
});

test("upgrading counts a deleted song whose album left for its artist in the kept totals too", async () => {
  const db = await openTestDatabase({ through: "0084_stream_history" });
  const song = addSong(db, "Low Tide", "Paper Kites");
  addSong(db, "Night Bus", "Paper Kites");
  recordPlay(db, play(song, 1_000));
  deleteSong(db, song);
  settleKeptTotals(db);
  // As the kept totals settled it before: no credit without its album.
  db.run(sql`DELETE FROM play_credits WHERE song = ${`t:${song}`} AND kind <> 'song'`);
  assert.deepEqual(ranking(db), []);

  await migrateTestDatabase(db);
  settleKeptTotals(db);

  assert.ok(keptTotalsSettled(db));
  assert.deepEqual(ranking(db), [["paper kites", 1]]);
});

test("upgrading gives a collaboration's plays back to its artist that left while the other stayed", async () => {
  const db = await openTestDatabase({ through: "0084_stream_history" });
  addSong(db, "Solo", "Paper Kites");
  const duet = addSong(db, "Low Tide", "Paper Kites & Moth Lane");
  for (const at of [1_000, 2_000]) recordPlay(db, play(duet, at));
  // Moth Lane's only song goes: Moth Lane leaves and takes its credit; Paper Kites keeps its own.
  deleteSong(db, duet);
  addSong(db, "Night Bus", "Moth Lane");
  assert.deepEqual(ranking(db), [["paper kites", 2]]);

  await migrateTestDatabase(db);

  assert.deepEqual(ranking(db), [
    ["moth lane", 2],
    ["paper kites", 2],
  ]);
});

test("upgrading leaves a deleted song alone when its last play names other artists than it kept", async () => {
  const db = await openTestDatabase({ through: "0084_stream_history" });
  const song = addSong(db, "Low Tide", "Glass Owl");
  recordPlay(db, play(song, 1_000));
  // Retagged after its last play: it now credits Paper Kites, which stays in the Library.
  addSong(db, "Night Bus", "Paper Kites");
  db.run(sql`UPDATE tracks SET artist_credit = 'Paper Kites',
    artist_id = (SELECT id FROM artists WHERE key = 'paper kites') WHERE id = ${song}`);
  relinkCredits(db, creditSplits());
  deleteSong(db, song);
  addSong(db, "Elsewhere", "Glass Owl");
  assert.deepEqual(ranking(db), [["paper kites", 1]]);

  await migrateTestDatabase(db);

  assert.deepEqual(ranking(db), [["paper kites", 1]]);
});

test("upgrading gives a deleted song with no album tag its plays back once it is downloaded again", async () => {
  const db = await openTestDatabase({ through: "0084_stream_history" });
  const tagless = (title: string) => {
    const id = addTrack(db, { title, artist: "Paper Kites", album: UNKNOWN_ALBUM });
    relinkCredits(db, creditSplits());
    return id;
  };
  const song = tagless("Low Tide");
  recordPlay(db, play(song, 1_000));
  deleteSong(db, song);
  tagless("Low Tide");

  await migrateTestDatabase(db);

  assert.deepEqual(
    albumPlayTotals(creditedPlayTotals(db, { from: null, to: 100_000 })).map((album) => [
      album.sortKey,
      album.countedPlays,
    ]),
    [["unknown album", 1]],
  );
});

test("an album that leaves with no played song keeps nothing for its return", async () => {
  const db = await openTestDatabase();
  const played = addSong(db, "Low Tide", "Paper Kites");
  recordPlay(db, play(played, 1_000));
  deleteSong(db, addSong(db, "Unplayed", "Paper Kites"));
  deleteSong(db, played);

  assert.deepEqual(
    db.all<{ title: string }>(sql`SELECT key AS "title" FROM left_albums`).map((row) => row.title),
    [albumKey("Low Tide", "Paper Kites")],
  );
});

test("the triggers keeping left credits look rows up by index, never through every play", async () => {
  const db = await openTestDatabase();
  const triggers = db.all<{ name: string; body: string }>(
    sql`SELECT name, sql AS body FROM sqlite_master WHERE type = 'trigger'
      AND name IN ('park_artist_credits', 'restore_artist_credits', 'park_album', 'restore_album')`,
  );
  assert.equal(triggers.length, 4);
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
