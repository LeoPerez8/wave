import assert from "node:assert/strict";
import { test } from "node:test";

import { sql } from "drizzle-orm";

import { listSongs } from "./libraryQueries.ts";
import { songsAddedSince } from "./madeForYou.ts";
import { addTrack, openTestDatabase } from "./testDatabase.ts";

test("Just arrived reads the songs added from a moment on, as the song list has them", async () => {
  const db = await openTestDatabase();
  const old = addTrack(db, { title: "Old", album: "Before", artist: "Someone" });
  const fresh = addTrack(db, { title: "Fresh", album: "After", artist: "Someone" });
  db.run(sql`UPDATE tracks SET added_at = 1000 WHERE id = ${old}`);
  db.run(sql`UPDATE tracks SET added_at = 5000 WHERE id = ${fresh}`);
  const read = songsAddedSince(db, 5000);
  assert.deepEqual(
    read.map((song) => song.id),
    [fresh],
  );
  assert.deepEqual(
    read[0],
    listSongs(db).find((song) => song.id === fresh),
  );
  assert.deepEqual(
    songsAddedSince(db, 1000)
      .map((song) => song.id)
      .sort(),
    [old, fresh].sort(),
  );
});
