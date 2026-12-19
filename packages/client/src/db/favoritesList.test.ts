/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import {
  favoriteLastPlayed,
  ytFavoriteWithoutFile,
  type FavoriteEntry,
  type PlayEvent,
  type YtAlbumSong,
  type YtSong,
} from "@wave/core";
import { sql } from "drizzle-orm";

import type { FavoriteRow } from "./playHistory.ts";
import { saveImportedPlays } from "./blackPlayer.ts";
import { addFavoritesWithoutFile } from "./favoritesWithoutFile.ts";
import { listFavoriteEntries, selectFavoritePlays } from "./favoritesList.ts";
import { homeSections, recordPlay, setFavorites, type HomeFavoriteRow } from "./playHistory.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";
import { deleteTracksById } from "./tracks.ts";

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

describe("Favorites by Last played: when each favorite's latest counted play started", () => {
  /** A play of [trackId] ("yt:<video>" for a stream) that started at [startedAt]. */
  const play = (trackId: string, startedAt: number, counted = true): PlayEvent => ({
    trackId,
    context: null,
    startedAt,
    listenedMs: counted ? 180_000 : 5_000,
    durationMs: 180_000,
    endReason: counted ? "completed" : "skipped",
    counted,
    source: "phone",
  });
  const streamed = (song: YtSong, startedAt: number, counted = true): void => {
    const queued: YtAlbumSong = { ...song, album: song.album ?? null, albumId: null };
    recordPlay(db, play(`yt:${song.videoId}`, startedAt, counted), false, queued);
  };
  /** When each listed favorite last played, by title, as Favorites' Last played reads it. */
  const lastPlayed = (): Record<string, number | undefined> => {
    const plays = selectFavoritePlays(db);
    return Object.fromEntries(
      listFavoriteEntries(db).map((entry) => [
        entry.source === "library" ? entry.track.title : entry.song.title,
        favoriteLastPlayed(entry, plays),
      ]),
    );
  };

  test("a Library favorite takes its latest counted play; a skip and an unplayed one don't", () => {
    const veridis = addTrack(db, { title: "Veridis Quo" });
    const digital = addTrack(db, { title: "Digital Love" });
    setFavorites(db, [veridis, digital], true, 100);
    recordPlay(db, play(String(veridis), 1_000));
    recordPlay(db, play(String(veridis), 3_000));
    recordPlay(db, play(String(veridis), 5_000, false));
    assert.deepEqual(lastPlayed(), { "Veridis Quo": 3_000, "Digital Love": undefined });
  });

  test("a song downloaded from YT Music keeps the plays from when it streamed", () => {
    const crushSong = ytSong("crush", "Instant Crush");
    streamed(crushSong, 7_000);
    const crush = addTrack(db, { title: "Instant Crush" });
    db.run(sql`UPDATE tracks SET video_id = 'crush' WHERE id = ${crush}`);
    setFavorites(db, [crush], true, 100);
    recordPlay(db, play(String(crush), 2_000));
    assert.deepEqual(lastPlayed(), { "Instant Crush": 7_000 });
  });

  test("a favorite without a file finds its plays by video, and by recording key once its file left", () => {
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("touch", "Touch"))], 100);
    streamed(ytSong("touch", "Touch"), 4_000);
    // Played from its file, then the file left the Library: the favorite keeps no track id.
    const fresh = addTrack(db, {
      title: "Fresh",
      album: "Random Access Memories",
      artist: "Daft Punk",
      trackNumber: 7,
    });
    const within = addTrack(db, {
      title: "Within",
      album: "Random Access Memories",
      artist: "Daft Punk",
      trackNumber: 3,
    });
    recordPlay(db, play(String(fresh), 6_000));
    recordPlay(db, play(String(within), 9_000));
    deleteTracksById(db, [fresh, within]);
    addFavoritesWithoutFile(
      db,
      [
        {
          id: "rk:fresh",
          song: {
            source: "unsearched",
            song: {
              title: "Fresh",
              artists: ["Daft Punk"],
              album: "Random Access Memories",
              durationMs: 300_000,
              artworkUrl: null,
            },
          },
        },
      ],
      200,
    );
    // Another song of the album lends it nothing.
    assert.deepEqual(lastPlayed(), { Fresh: 6_000, Touch: 4_000 });
  });

  test("plays imported from BlackPlayer count, with their estimated dates", () => {
    const aerodynamic = addTrack(db, { title: "Aerodynamic" });
    setFavorites(db, [aerodynamic], true, 100);
    saveImportedPlays(db, [{ trackId: aerodynamic, startedAt: 8_000 }]);
    assert.deepEqual(lastPlayed(), { Aerodynamic: 8_000 });
  });
});
