/**
 * #1661: a download's fill-in writes its song's genre, year and lyrics, then drops only what that
 * left empty (its old genre, album, artists), by index, not over the whole Library.
 */
import { normalizeTrack } from "@wave/core";
import assert from "node:assert/strict";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import type { IndexedTrack } from "../types.ts";
import { creditSplits } from "./credits.ts";
import { pruneLeftBy, saveBatch, selectFiledUnder } from "./save.ts";
import {
  closeTestDatabase,
  openTestDatabase,
  traceQueries,
  type TestDatabase,
} from "./testDatabase.ts";

const file = (
  path: string,
  tags: { title: string; artist: string; album: string; genre?: string },
): IndexedTrack => ({
  ...normalizeTrack({ path, durationMs: 200_000, ...tags }),
  sizeBytes: 1_000,
  modifiedAt: 0,
  sampleRate: null,
  bitrateKbps: null,
  artworkHash: null,
  hasLyrics: false,
  explicit: "unknown",
  videoId: null,
});

const names = (db: TestDatabase, table: "genres" | "albums" | "artists") =>
  db
    .all<{ name: string }>(
      table === "albums"
        ? sql`SELECT title AS "name" FROM albums ORDER BY title`
        : sql.raw(`SELECT name AS "name" FROM ${table} ORDER BY name`),
    )
    .map((row) => row.name);

/** A Library of [count] songs, and one left-over genre no song has (not the edit's to drop). */
const library = (db: TestDatabase, splits: ReturnType<typeof creditSplits>, count: number) => {
  saveBatch(
    db,
    splits,
    Array.from({ length: count }, (_, i) =>
      file(`/Music/${i}.m4a`, {
        title: `Song ${i}`,
        artist: `Artist ${i % 20}`,
        album: `Album ${i % 40}`,
        genre: "Rock",
      }),
    ),
    [],
    [],
    1,
    { linkEntries: false },
  );
  db.run(sql`INSERT INTO genres (key, name, sort) VALUES ('leftover', 'Leftover', 'leftover')`);
  // The scan's end leaves the session's credits filed as they split.
  splits.stale = false;
};

test("a tag edit drops its song's old genre by index, leaving what else is empty for the scan", async () => {
  const db = await openTestDatabase();
  try {
    const splits = creditSplits();
    library(db, splits, 300);
    const song = { title: "Nude", artist: "Radiohead", album: "In Rainbows" };
    const path = "/Music/Nude.m4a";
    saveBatch(db, splits, [file(path, { ...song, genre: "Trip Hop" })], [], [], 2, {
      linkEntries: false,
    });
    splits.stale = false;

    const before = selectFiledUnder(db, [path]);
    saveBatch(db, splits, [file(path, { ...song, genre: "Alternative" })], [], [], 3, {
      linkEntries: false,
    });
    const { queries } = traceQueries(db, () =>
      db.transaction((tx) => pruneLeftBy(tx, splits, [path], before)),
    );

    const genres = names(db, "genres");
    assert.ok(!genres.includes("Trip Hop"), "the old genre went");
    assert.ok(genres.includes("Alternative"));
    assert.ok(genres.includes("Leftover"), "only what the edit left empty is pruned");
    assert.ok(names(db, "albums").includes("In Rainbows"));
    assert.ok(names(db, "artists").includes("Radiohead"));
    const plans = queries.flatMap((query) => query.plan);
    const scans = plans.filter((step) =>
      /^SCAN (tracks|albums|artists|genres|track_artists)\b/u.test(step),
    );
    assert.deepEqual(scans, [], `the prune scanned a whole table: ${JSON.stringify(plans)}`);
    const rows = queries.reduce((sum, query) => sum + query.rows, 0);
    assert.ok(rows < 50, `the prune stepped through ${rows} rows`);
  } finally {
    closeTestDatabase(db);
  }
});

test("a tag edit that moves its song to another album drops the old album and its artist", async () => {
  const db = await openTestDatabase();
  try {
    const splits = creditSplits();
    library(db, splits, 30);
    const path = "/Music/Song.m4a";
    saveBatch(
      db,
      splits,
      [file(path, { title: "Song", artist: "Artist 1", album: "Single" })],
      [],
      [],
      2,
      { linkEntries: false },
    );
    splits.stale = false;
    const before = selectFiledUnder(db, [path]);
    saveBatch(
      db,
      splits,
      [file(path, { title: "Song", artist: "Artist 1", album: "Album 1" })],
      [],
      [],
      3,
      { linkEntries: false },
    );
    db.transaction((tx) => pruneLeftBy(tx, splits, [path], before));
    assert.ok(!names(db, "albums").includes("Single"));
    assert.ok(names(db, "artists").includes("Artist 1"));
  } finally {
    closeTestDatabase(db);
  }
});

test("a tag edit that changes a credit prunes the whole Library, as a scan's end", async () => {
  const db = await openTestDatabase();
  try {
    const splits = creditSplits();
    library(db, splits, 30);
    const path = "/Music/Song.m4a";
    saveBatch(
      db,
      splits,
      [file(path, { title: "Song", artist: "Solo", album: "Alone" })],
      [],
      [],
      2,
      {
        linkEntries: false,
      },
    );
    splits.stale = false;
    const before = selectFiledUnder(db, [path]);
    saveBatch(
      db,
      splits,
      [file(path, { title: "Song", artist: "Artist 1", album: "Alone" })],
      [],
      [],
      3,
      { linkEntries: false },
    );
    db.transaction((tx) => pruneLeftBy(tx, splits, [path], before));
    assert.ok(!names(db, "artists").includes("Solo"));
    assert.ok(!names(db, "genres").includes("Leftover"), "the whole Library was pruned");
  } finally {
    closeTestDatabase(db);
  }
});
