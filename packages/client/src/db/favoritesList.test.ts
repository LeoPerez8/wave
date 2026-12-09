/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { ytFavoriteWithoutFile, type FavoriteEntry, type YtSong } from "@wave/core";
import { sql } from "drizzle-orm";

import type { FavoriteRow } from "./playHistory.ts";
import { addFavoritesWithoutFile } from "./favoritesWithoutFile.ts";
import { listFavoriteEntries } from "./favoritesList.ts";
import { homeSections, setFavorites, type HomeFavoriteRow } from "./playHistory.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";

let db: TestDatabase;

beforeEach(async () => {
  db = await openTestDatabase();
});

const ytSong = (videoId: string, title: string): YtSong => ({
  videoId,
  title,
  artists: ["Daft Punk"],
  album: "Random Access Memories",
  durationMs: 300_000,
  artworkUrl: null,
  explicit: false,
});

const titles = (entries: readonly FavoriteEntry<FavoriteRow>[]): string[] =>
  entries.map((entry) => (entry.source === "library" ? entry.track.title : entry.song.title));

describe("Library › Favorites", () => {
  test("lists Library favorites and favorites without a file by star date", () => {
    const aerodynamic = addTrack(db, { title: "Aerodynamic" });
    const oneMoreTime = addTrack(db, { title: "One More Time" });
    setFavorites(db, [oneMoreTime], true, 100);
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("crush", "Instant Crush"))], 200);
    setFavorites(db, [aerodynamic], true, 300);
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("touch", "Touch"))], 400);

    const entries = listFavoriteEntries(db);
    assert.deepEqual(titles(entries), ["Touch", "Aerodynamic", "Instant Crush", "One More Time"]);
    const touch = entries[0];
    assert.ok(touch?.source === "stream");
    assert.equal(touch.song.videoId, "touch");
  });

  test("an unstarred favorite without a file leaves the list", () => {
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("crush", "Instant Crush"))], 200);
    db.run(sql`UPDATE favorites_without_file SET deleted = 1`);
    assert.deepEqual(listFavoriteEntries(db), []);
  });

  test("a favorite whose song the Library has starred shows once, as the Library song", () => {
    const crush = addTrack(db, { title: "Instant Crush" });
    db.run(sql`UPDATE tracks SET video_id = 'crush' WHERE id = ${crush}`);
    setFavorites(db, [crush], true, 300);
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("crush", "Instant Crush"))], 200);

    const entries = listFavoriteEntries(db);
    assert.deepEqual(
      entries.map((entry) => entry.source),
      ["library"],
    );
  });
});

test("two favorites without a file of one video (one kept under a recording key) show once", () => {
  addFavoritesWithoutFile(
    db,
    [{ id: "rk:crush", song: { source: "stream", song: ytSong("crush", "Instant Crush") } }],
    100,
  );
  // As the Wave account can send it: another phone starred the video.
  db.run(sql`INSERT INTO favorites_without_file (favorite_id, song, added_at, changed_at, phone_id, deleted, pushed)
    SELECT 'yt:crush', song, 200, 200, phone_id, 0, 1 FROM favorites_without_file WHERE favorite_id = 'rk:crush'`);
  addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("touch", "Touch"))], 300);
  assert.deepEqual(titles(listFavoriteEntries(db)), ["Touch", "Instant Crush"]);
});

describe("Home's Favorites", () => {
  const home = (scope?: "files"): string[] =>
    homeSections(db, scope).favorites.map((row: HomeFavoriteRow) =>
      row.source === "library" ? row.track.title : row.song.title,
    );

  test("lists favorites without a file that stream among the Library's, by star date", () => {
    const aerodynamic = addTrack(db, { title: "Aerodynamic" });
    setFavorites(db, [aerodynamic], true, 100);
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("crush", "Instant Crush"))], 200);
    assert.deepEqual(home(), ["Instant Crush", "Aerodynamic"]);
    const crush = homeSections(db).favorites[0];
    assert.ok(crush?.source === "stream");
    assert.equal(crush.song.videoId, "crush");
  });

  test("shows the 10 most recently starred", () => {
    for (let n = 0; n < 6; n += 1) {
      setFavorites(db, [addTrack(db, { title: `Library ${n}` })], true, n * 2);
      addFavoritesWithoutFile(
        db,
        [ytFavoriteWithoutFile(ytSong(`v${n}`, `Stream ${n}`))],
        n * 2 + 1,
      );
    }
    assert.deepEqual(home(), [
      "Stream 5",
      "Library 5",
      "Stream 4",
      "Library 4",
      "Stream 3",
      "Library 3",
      "Stream 2",
      "Library 2",
      "Stream 1",
      "Library 1",
    ]);
  });

  test("an unstarred favorite without a file leaves it", () => {
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("crush", "Instant Crush"))], 200);
    db.run(sql`UPDATE favorites_without_file SET deleted = 1`);
    assert.deepEqual(home(), []);
  });

  test("a favorite whose song the Library has starred shows once, as the Library song", () => {
    const crush = addTrack(db, { title: "Instant Crush (file)" });
    db.run(sql`UPDATE tracks SET video_id = 'crush' WHERE id = ${crush}`);
    setFavorites(db, [crush], true, 100);
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("crush", "Instant Crush"))], 200);
    assert.deepEqual(home(), ["Instant Crush (file)"]);
  });

  test("two favorites without a file of one video show once, at the first star", () => {
    addFavoritesWithoutFile(
      db,
      [{ id: "rk:crush", song: { source: "stream", song: ytSong("crush", "Instant Crush") } }],
      100,
    );
    db.run(sql`INSERT INTO favorites_without_file (favorite_id, song, added_at, changed_at, phone_id, deleted, pushed)
      SELECT 'yt:crush', song, 300, 300, phone_id, 0, 1 FROM favorites_without_file WHERE favorite_id = 'rk:crush'`);
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("touch", "Touch"))], 200);
    assert.deepEqual(home(), ["Touch", "Instant Crush"]);
  });

  test("Android Auto's Home (songs with a file) leaves them out", () => {
    const aerodynamic = addTrack(db, { title: "Aerodynamic" });
    setFavorites(db, [aerodynamic], true, 100);
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("crush", "Instant Crush"))], 200);
    assert.deepEqual(home("files"), ["Aerodynamic"]);
  });
});
