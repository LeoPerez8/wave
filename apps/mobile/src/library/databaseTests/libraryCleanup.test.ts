/** #3460: a scan's end cleans up the Library only when something the clean-up reads changed. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { creditSplits } from "@wave/client/db/credits";
import { pruneOrphans } from "@wave/client/db/save";
import {
  addTrack,
  closeTestDatabase,
  openTestDatabase,
  traceQueries,
  type TestDatabase,
} from "@wave/client/testing";

import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";

const root = fileURLToPath(new URL("../../../../../", import.meta.url));
type Store = Awaited<ReturnType<typeof loadLibraryStore>>;

let db: TestDatabase;
let store: Store;

/** What a clean-up can change, row by row. */
const library = () =>
  Object.fromEntries(
    ["albums", "artists", "genres", "folders", "track_artists", "album_artists", "song_artists"]
      .map((table) => [table, db.all(sql.raw(`SELECT * FROM ${table} ORDER BY 1, 2, 3`))])
      .concat([
        ["filed", db.all(sql`SELECT id, album_id, artist_id, genre_id, folder_id FROM tracks`)],
      ] as never),
  );

/** How many clean-ups the end of a scan that found nothing new ran; they leave none to do. */
const scanEnds = (of: Store = store, paths: readonly string[] = []): number => {
  const { queries } = traceQueries(db, () => Effect.runSync(of.filesGone(paths)));
  const runs = queries.filter((query) => /^\s*DELETE FROM albums/i.test(query.sql)).length;
  if (runs === 0) assert.ok(queries.length <= 1, "a skip reads one row");
  // Skipped or run, the Library is as a forced clean-up by a new process leaves it.
  const left = library();
  const undone = new Error("undo");
  assert.throws(() => {
    db.transaction((tx) => {
      pruneOrphans(tx, creditSplits());
      assert.deepEqual(library(), left);
      throw undone;
    });
  }, undone);
  return runs;
};

const restarted = () => loadLibraryStore(root, db);

beforeEach(async () => {
  db = await openTestDatabase();
  store = await restarted();
  db.run(sql`INSERT INTO artwork (hash, path, thumb_path, palette)
    VALUES ('one', '/1.jpg', '/1.t.jpg', '{}'), ('two', '/2.jpg', '/2.t.jpg', '{}')`);
  addTrack(db, { title: "First", artist: "Ana", album: "Red", genre: "Rock" });
  addTrack(db, { title: "Second", artist: "Ana", album: "Blue", genre: "Jazz" });
  addTrack(db, { title: "Third", artist: "Bia", album: "Green", genre: "Jazz" });
  db.run(sql`INSERT INTO folders (path, name) VALUES ('/Other', 'Other')`);
  db.run(sql`UPDATE tracks SET folder_id = (SELECT id FROM folders WHERE path = '/Other')
    WHERE title = 'Third'`);
  assert.equal(scanEnds(), 1);
});
afterEach(() => closeTestDatabase(db));

test("scans that change nothing clean up no more", () => {
  assert.equal(scanEnds(), 0);
  assert.equal(scanEnds(), 0);
});

test("a write the clean-up doesn't read leaves it skipped", () => {
  db.run(sql`INSERT INTO play_events (track_id, started_at, listened_ms, duration_ms, end_reason, counted)
    SELECT id, 1, 1, 1, 'skipped', 0 FROM tracks LIMIT 1`);
  assert.equal(scanEnds(), 0);
  db.run(sql`UPDATE play_events SET listened_ms = 5000`);
  db.run(sql`UPDATE tracks SET title = 'Retitled', title_sort = 'retitled' WHERE title = 'Second'`);
  Effect.runSync(store.markScanned(["/Music"], 1));
  assert.equal(scanEnds(), 0);
});

test("a new process cleans up no more when the last one left nothing", async () => {
  const next = await restarted();
  assert.equal(scanEnds(next), 0);
  assert.equal(scanEnds(next), 0);
});

test("a new process cleans up once what the last one left", async () => {
  addTrack(db, { title: "Fourth", artist: "Caio", album: "Red" });
  const next = await restarted();
  assert.equal(scanEnds(next), 1);
  assert.equal(scanEnds(next), 0);
  assert.equal(scanEnds(await restarted()), 0);
});

test("an interrupted scan keeps its clean-up due for the next process", async () => {
  const [gone] = db.all<{ path: string }>(sql`SELECT path FROM tracks WHERE title = 'Third'`);
  Effect.runSync(store.filesGone([gone!.path], true));
  const next = await restarted();
  assert.equal(scanEnds(next), 1);
  assert.equal(db.all(sql`SELECT 1 FROM artists WHERE name = 'Bia'`).length, 0);
  assert.equal(scanEnds(next), 0);
});

test("a clean-up that is undone keeps itself due", () => {
  db.run(sql`DELETE FROM tracks WHERE title = 'Third'`);
  assert.throws(() =>
    db.transaction((tx) => {
      pruneOrphans(tx, creditSplits());
      throw new Error("closed");
    }),
  );
  assert.equal(scanEnds(), 1);
  assert.equal(scanEnds(), 0);
});

test("a new rule for credits, or another Wave version, cleans up once", async () => {
  db.run(sql`UPDATE credit_revision SET verified = NULL`);
  store = await restarted();
  assert.equal(scanEnds(), 1);
  assert.equal(scanEnds(), 0);
  db.transaction((tx) => pruneOrphans(tx, creditSplits(undefined, "0.0.1")));
  assert.equal(scanEnds(), 1);
  assert.equal(scanEnds(), 0);
});

const WRITES: Record<string, () => void> = {
  "a song came": () => addTrack(db, { title: "New", artist: "Duda", album: "Red" }),
  "a song left": () => db.run(sql`DELETE FROM tracks WHERE title = 'Third'`),
  "a song changed album": () =>
    db.run(sql`UPDATE tracks SET album_id = (SELECT id FROM albums WHERE title = 'Red')
      WHERE title = 'Second'`),
  "a song changed folder": () =>
    db.run(sql`UPDATE tracks SET folder_id = (SELECT folder_id FROM tracks WHERE title = 'First')`),
  "a folder came with no song": () =>
    db.run(sql`INSERT INTO folders (path, name) VALUES ('/Empty', 'Empty')`),
  "a song changed genre": () =>
    db.run(sql`UPDATE tracks SET genre_id = (SELECT id FROM genres WHERE name = 'Jazz')`),
  "a song changed credit": () =>
    db.run(sql`UPDATE tracks SET artist_credit = 'Ana & Bia' WHERE title = 'First'`),
  "a song's primary artist changed": () =>
    db.run(sql`UPDATE tracks SET artist_id = (SELECT id FROM artists WHERE name = 'Bia')
      WHERE title = 'First'`),
  "an album changed cover": () =>
    db.run(sql`UPDATE albums SET artwork_hash = 'two' WHERE title = 'Blue'`),
  "an album changed year": () => db.run(sql`UPDATE albums SET year = 2001 WHERE title = 'Blue'`),
  "an album changed its place by title": () =>
    db.run(sql`UPDATE albums SET title_sort = 'zzz' WHERE title = 'Blue'`),
  "an artist's image went": () =>
    db.run(sql`UPDATE artists SET artwork_hash = 'one' WHERE name = 'Bia'`),
  "an artist came with no song": () =>
    db.run(sql`INSERT INTO artists (key, name, sort) VALUES ('eva', 'Eva', 'eva')`),
  "a genre came with no song": () =>
    db.run(sql`INSERT INTO genres (key, name, sort) VALUES ('polka', 'Polka', 'polka')`),
  "a genre changed key": () => db.run(sql`UPDATE genres SET key = 'other' WHERE name = 'Jazz'`),
  "a genre's last listed song went": () =>
    db.run(
      sql`DELETE FROM genre_order WHERE genre_id = (SELECT id FROM genres WHERE name = 'Rock')`,
    ),
};
for (const [name, write] of Object.entries(WRITES))
  test(`${name}: one clean-up`, () => {
    write();
    assert.equal(scanEnds(), 1);
    assert.equal(scanEnds(), 0);
  });

/** Links a save always files itself: left unfiled, the next process files them. */
const UNFILED: Record<string, () => void> = {
  "a song's artist link went": () =>
    db.run(sql`DELETE FROM track_artists WHERE track_id =
      (SELECT id FROM tracks WHERE title = 'Third')`),
  "an album changed credit": () =>
    db.run(sql`UPDATE albums SET album_artist_credit = 'Bia' WHERE title = 'Blue'`),
};
for (const [name, write] of Object.entries(UNFILED))
  test(`${name}: one clean-up by the next process`, async () => {
    write();
    store = await restarted();
    assert.equal(scanEnds(), 1);
    assert.equal(scanEnds(), 0);
  });

test("a decision that kept a genre and changed or went: one clean-up each", () => {
  const [song] = db.all<{ id: number }>(sql`SELECT id FROM tracks WHERE title = 'First'`);
  const genre = (key: string) =>
    db.run(sql`INSERT INTO genres (key, name, sort) VALUES (${key}, ${key}, ${key})`);
  genre("polka");
  db.run(sql`INSERT INTO track_genre_decisions
      (track_id, recording, rules, genre_key, genre, confirmed, replaces_tag)
    VALUES (${song!.id}, 'r', '1', 'polka', 'polka', 0, 0)`);
  assert.equal(scanEnds(), 1);
  assert.equal(scanEnds(), 0);
  db.run(sql`UPDATE track_genre_decisions SET genre_key = NULL`);
  assert.equal(scanEnds(), 1);
  assert.equal(scanEnds(), 0);
  genre("polka");
  db.run(sql`UPDATE track_genre_decisions SET genre_key = 'polka'`);
  assert.equal(scanEnds(), 1);
  db.run(sql`DELETE FROM track_genre_decisions`);
  assert.equal(scanEnds(), 1);
  assert.equal(scanEnds(), 0);
});
