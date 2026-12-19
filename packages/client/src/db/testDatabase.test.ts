import assert from "node:assert/strict";
import test from "node:test";

import { sql } from "drizzle-orm";

import { createPlaylist } from "./playlists.ts";
import { songsOfTracks } from "./songs.ts";
import {
  addTrack,
  closeTestDatabase,
  openTestDatabase,
  openTestDatabaseImage,
  snapshotTestDatabase,
  testDatabaseImage,
  type TestDatabase,
} from "./testDatabase.ts";

const phoneId = (db: TestDatabase): string =>
  db.get<{ phone_id: string }>(sql`SELECT phone_id FROM phone`)!.phone_id;

/** A database with a playlist made on it and a star from another install. */
const original = async (): Promise<TestDatabase> => {
  const db = await openTestDatabase();
  const trackId = addTrack(db, { title: "Pink Moon", artist: "Nick Drake" });
  createPlaylist(db, "Made here", [{ source: "library", trackId }], 1000);
  const [songId] = songsOfTracks(db, [trackId]);
  db.run(sql`INSERT INTO song_stars (song_id, added_at, changed_at, phone_id)
    VALUES (${songId}, 1000, 1000, 'another-install')`);
  return db;
};

/** Each copy is an install of its own: it has its own phone id, and its rows are its own. */
const assertNewInstall = (copy: TestDatabase, from: TestDatabase): void => {
  assert.notEqual(phoneId(copy), phoneId(from));
  const playlist = copy.get<{ phone_id: string }>(sql`SELECT phone_id FROM playlists`);
  assert.equal(playlist?.phone_id, phoneId(copy));
  const favorite = copy.get<{ phone_id: string }>(sql`SELECT phone_id FROM favorites`);
  assert.equal(favorite?.phone_id, "another-install");
};

test("two test databases are two installs", async () => {
  const one = await openTestDatabase();
  const two = await openTestDatabase();
  try {
    assert.notEqual(phoneId(one), phoneId(two));
  } finally {
    closeTestDatabase(one);
    closeTestDatabase(two);
  }
});

test("a snapshot's copies are new installs that keep what the original made as theirs", async () => {
  const db = await original();
  const open = snapshotTestDatabase(db);
  const first = await open();
  const second = await open();
  try {
    assertNewInstall(first, db);
    assertNewInstall(second, db);
    assert.notEqual(phoneId(first), phoneId(second));
  } finally {
    closeTestDatabase(db);
    closeTestDatabase(first);
    closeTestDatabase(second);
  }
});

test("a copy of a database image is a new install that keeps what the original made as its own", async () => {
  const db = await original();
  const image = testDatabaseImage(db);
  const first = await openTestDatabaseImage(image);
  const second = await openTestDatabaseImage(image);
  try {
    assertNewInstall(first, db);
    assertNewInstall(second, db);
    assert.notEqual(phoneId(first), phoneId(second));
  } finally {
    closeTestDatabase(db);
    closeTestDatabase(first);
    closeTestDatabase(second);
  }
});
