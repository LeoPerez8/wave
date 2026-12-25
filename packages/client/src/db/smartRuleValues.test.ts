import assert from "node:assert/strict";
import { test } from "node:test";

import { sql } from "drizzle-orm";

import { smartPlaylistSongs } from "./madeForYou.ts";
import { smartRuleNames } from "./smartRuleValues.ts";
import { addMissingSong, addTrack, openTestDatabase } from "./testDatabase.ts";

test("each light row carries its genre, its album and every artist it's credited to, by key", async () => {
  const db = await openTestDatabase();
  const duet = addTrack(db, {
    title: "Duet",
    artist: "Ariana Grande",
    album: "Hits",
    albumArtist: "Various Artists",
    genre: "pop",
  });
  // A featured artist, as a split credit files it.
  db.run(
    sql`INSERT INTO artists (key, name, sort) VALUES ('social house', 'Social House', 'social house')`,
  );
  db.run(sql`INSERT INTO track_artists (track_id, artist_id, position)
    VALUES (${duet}, (SELECT id FROM artists WHERE key = 'social house'), 1)`);
  const missing = addMissingSong(db, { title: "Gone", artist: "Os Faróis" });
  const read = new Map(smartPlaylistSongs(db, 0).map((row) => [row.id, row]));
  const albumKey = (id: number) =>
    db.get<{ key: string }>(
      sql`SELECT albums.key AS "key" FROM albums JOIN tracks ON tracks.album_id = albums.id
        WHERE tracks.id = ${id}`,
    )!.key;
  assert.equal(read.get(duet)?.genreKey, "pop");
  assert.equal(read.get(duet)?.albumKey, albumKey(duet));
  assert.deepEqual([...(read.get(duet)?.artistKeys ?? [])].sort(), [
    "ariana grande",
    "social house",
    "various artists",
  ]);
  // A missing song is the Library's too; one with no genre has none.
  assert.equal(read.get(missing)?.genreKey, null);
  assert.deepEqual(read.get(missing)?.artistKeys, ["os faróis"]);
});

test("the value card reads the Library's genres, artists and albums by name", async () => {
  const db = await openTestDatabase();
  addTrack(db, { title: "One", artist: "Queen", album: "Greatest Hits", genre: "rock" });
  assert.deepEqual(smartRuleNames(db, "genre"), [{ key: "rock", name: "rock", sort: "rock" }]);
  assert.deepEqual(
    smartRuleNames(db, "artist").map(({ key, name }) => ({ key, name })),
    [{ key: "queen", name: "Queen" }],
  );
  assert.deepEqual(
    smartRuleNames(db, "album").map(({ name, artist }) => ({ name, artist })),
    [{ name: "Greatest Hits", artist: "Queen" }],
  );
});
