/**
 * #1589: the song list, Home's mix songs and the playable songs read with one
 * raw statement each (`songRows`), not Drizzle's mapping of `songColumns`.
 * Every field of every row is what `trackQuery` gives, read here or replayed.
 */
import assert from "node:assert/strict";
import { before, test } from "node:test";

import { asc, gt, inArray, sql } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import { listSongs } from "./libraryQueries.ts";
import { mixSongs, mixSongsPage } from "./mixInputs.ts";
import { readConnections, replayRead } from "./offThreadReads.ts";
import * as schema from "./schema.ts";
import {
  addLibrary,
  addMissingSong,
  addTrack,
  asyncReadClient,
  openTestDatabase,
  type TestDatabase,
} from "./testDatabase.ts";
import { BY_TITLE, selectPlayableSongs, trackQuery } from "./tracks.ts";

let db: TestDatabase;
let ids: number[];

before(async () => {
  db = await openTestDatabase();
  addLibrary(db, { tracks: 300, artists: 12, albums: 20 });
  const lyrics = addTrack(db, {
    title: "Airbag",
    album: "OK Computer",
    artist: "Radiohead",
    trackNumber: 1,
    year: 1997,
    genre: "Rock",
    hasLyrics: true,
    explicit: "explicit",
    artworkHash: "okc",
  });
  const shared = addTrack(db, {
    title: "Kiss Me More",
    album: "Planet Her",
    artist: "Doja Cat, SZA",
    explicit: "clean",
  });
  addMissingSong(db, { title: "Gone", album: "Away", artist: "Nobody" });
  addMissingSong(db, { title: "Gone", album: "Home", artist: "Nobody" });
  // What no fixture writes: a disc, an original date, and a credit naming two artists.
  db.run(sql`UPDATE tracks SET disc_number = 2, release_date = '1997-05-21' WHERE id = ${lyrics}`);
  db.run(sql`INSERT OR IGNORE INTO artists (key, name, sort) VALUES ('sza', 'SZA', 'sza')`);
  const sza = db.get<{ id: number }>(sql`SELECT id FROM artists WHERE key = 'sza'`)!.id;
  db.run(sql`DELETE FROM track_artists WHERE track_id = ${shared}`);
  db.run(sql`INSERT INTO track_artists (track_id, artist_id, position)
    SELECT id, artist_id, 0 FROM tracks WHERE id = ${shared}
    UNION ALL SELECT ${shared}, ${sza}, 1`);
  ids = db.all<{ id: number }>(sql`SELECT id FROM tracks ORDER BY id`).map((row) => row.id);
});

/** The rows as Drizzle maps `songColumns`, as every read did before #1589. */
const drizzleSongs = (d: LibraryDatabase) =>
  trackQuery(d)
    .orderBy(...BY_TITLE)
    .all();
const drizzlePage = (d: LibraryDatabase, after: number, rows: number | null) => {
  const query = trackQuery(d).where(gt(schema.tracks.id, after)).orderBy(asc(schema.tracks.id));
  return (rows === null ? query : query.limit(rows)).all();
};
const drizzlePlayable = (d: LibraryDatabase, some: readonly number[]) =>
  chunks(some).flatMap((chunk) =>
    trackQuery(d, "files").where(inArray(schema.tracks.id, chunk)).all(),
  );
const byId = <T extends { readonly id: number }>(rows: readonly T[]) =>
  rows.toSorted((a, b) => a.id - b.id);

test("the seed has every kind of field the parity checks", () => {
  const songs = drizzleSongs(db);
  const missing = songs.filter((song) => song.title === "Gone" && song.path === null);
  assert.equal(missing.length, 2);
  assert.ok(missing[0]!.id < missing[1]!.id);
  assert.ok(songs.some((song) => song.hasLyrics) && songs.some((song) => !song.hasLyrics));
  assert.ok(songs.some((song) => song.artistIds.length === 2));
  assert.ok(songs.some((song) => song.genre !== null) && songs.some((song) => song.genre === null));
  assert.ok(songs.some((song) => song.thumbPath !== null));
  assert.ok(songs.some((song) => song.discNumber !== null && song.releaseDate !== null));
  assert.deepEqual(
    new Set(songs.map((song) => song.explicit)),
    new Set(["explicit", "clean", "unknown"]),
  );
});

test("the song list is every field of Drizzle's rows, in its order", () => {
  const expected = drizzleSongs(db);
  const songs = listSongs(db);
  assert.equal(songs.length, expected.length);
  // Field by field, in Drizzle's key order, so a column out of place names itself.
  songs.forEach((song, at) => {
    assert.deepEqual(Object.keys(song), Object.keys(expected[at]!));
    assert.deepEqual(song, expected[at]);
  });
});

test("Home's mix songs page as Drizzle's pages, and whole", () => {
  for (const [after, rows] of [
    [0, 128],
    [ids[100]!, 7],
    [ids.at(-1)!, 128],
    [0, null],
  ] as const)
    assert.deepEqual(
      mixSongsPage(db, after, { genres: false }, rows),
      drizzlePage(db, after, rows),
    );
  assert.deepEqual(mixSongs(db, { genres: false }), drizzlePage(db, 0, null));
});

test("the playable songs are Drizzle's, missing songs and unknown ids left out", () => {
  const some = [...ids.filter((_, at) => at % 3 === 0), 999_999];
  assert.deepEqual(byId(selectPlayableSongs(db, some)), byId(drizzlePlayable(db, some)));
  assert.deepEqual(selectPlayableSongs(db, []), []);
  const missing = drizzleSongs(db).find((song) => song.path === null)!.id;
  assert.deepEqual(selectPlayableSongs(db, [missing]), []);
});

test("replayed off the JS thread, each read gives the same rows", async () => {
  const reads = readConnections(async () => asyncReadClient(db));
  const some = ids.slice(0, 40);
  let passes = 0;
  const read = (d: LibraryDatabase) => ({
    pass: passes++,
    songs: listSongs(d),
    page: mixSongsPage(d, ids[20]!, {}, 50),
    mix: mixSongs(d),
    playable: selectPlayableSongs(d, some),
  });
  // Twice: the second run's statements are fetched and decoded ahead of its pass.
  for (let run = 0; run < 2; run++) {
    passes = 0;
    const { value } = await replayRead(reads, read, () => 0);
    const ran = passes;
    assert.deepEqual({ ...value, pass: 0 }, { ...read(db), pass: 0 });
    assert.deepEqual(value.songs, drizzleSongs(db));
    if (run === 1) assert.equal(ran, 1, "a read run again is fetched ahead, in one pass");
  }
});
