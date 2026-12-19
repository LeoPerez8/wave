/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import {
  normalizeTrack,
  writePlaylistEntrySong,
  ytFavoriteWithoutFile,
  type YtSong,
} from "@wave/core";
import { sql } from "drizzle-orm";

import type { IndexedTrack } from "../types.ts";
import { libraryCounts, sectionSongCounts } from "./counts.ts";
import { creditSplits } from "./credits.ts";
import { listFavoriteEntries } from "./favoritesList.ts";
import { addFavoritesWithoutFile, selectFavoritesWithoutFile } from "./favoritesWithoutFile.ts";
import { removeSongs } from "./missingSongs.ts";
import { listFavorites, selectFavoriteTrackIds, setFavorites } from "./playHistory.ts";
import { saveBatch } from "./save.ts";
import { selectUnpushed } from "./syncRows.ts";
import {
  addTrack,
  migrateTestDatabase,
  openTestDatabase,
  star,
  type TestDatabase,
} from "./testDatabase.ts";

let db: TestDatabase;

beforeEach(async () => {
  db = await openTestDatabase();
});

const crush: YtSong = {
  videoId: "crush",
  title: "Glass Tide",
  artists: ["Night Ferry"],
  album: "Harbor Lights",
  durationMs: 337_000,
  artworkUrl: null,
  explicit: false,
};

/** [song] as a favorite without a file stores it. */
const stream = (song: YtSong) => writePlaylistEntrySong({ source: "stream", song });

const file = (path: string, title: string, videoId: string | null = null): IndexedTrack => ({
  ...normalizeTrack({
    path,
    title,
    artist: "Night Ferry",
    album: "Harbor Lights",
    durationMs: 337_000,
  }),
  sizeBytes: 1_000,
  modifiedAt: 0,
  sampleRate: null,
  bitrateKbps: null,
  artworkHash: null,
  hasLyrics: false,
  explicit: "unknown",
  videoId,
});

const save = (tracks: readonly IndexedTrack[], now = 1_000) =>
  saveBatch(db, creditSplits(), tracks, [], [], now);

const titles = (from: TestDatabase = db): string[] =>
  listFavoriteEntries(from).map((entry) =>
    entry.source === "library" ? entry.track.title : entry.song.title,
  );

/** Library › Favorites' count, checked against the list it counts. */
const count = (from: TestDatabase = db): number => {
  const { favorites } = libraryCounts(from);
  assert.equal(favorites, listFavoriteEntries(from).length);
  return favorites;
};

describe("a favorite stars the song", () => {
  test("deleting a downloaded favorite keeps it starred, streaming, at its star date", () => {
    const { trackIds } = save([file("/Music/crush.m4a", "Glass Tide", "crush")]);
    setFavorites(db, trackIds, true, 100);

    removeSongs(db, creditSplits(), trackIds, 2_000);

    assert.equal(count(), 1);
    const [kept] = selectFavoritesWithoutFile(db);
    assert.equal(kept?.addedAt, 100);
    assert.equal(kept?.song.source === "stream" && kept.song.song.videoId, "crush");
  });

  test("downloading it again stars the new file, once, keeping the star date", () => {
    const first = save([file("/Music/crush.m4a", "Glass Tide", "crush")]).trackIds;
    setFavorites(db, first, true, 100);
    removeSongs(db, creditSplits(), first, 2_000);

    const { trackIds, starred } = save([file("/Music/again/crush.m4a", "Glass Tide", "crush")]);

    assert.deepEqual(starred, trackIds);
    assert.deepEqual(selectFavoriteTrackIds(db), trackIds);
    assert.equal(count(), 1);
    assert.deepEqual(
      listFavorites(db).map((row) => row.starredAt),
      [100],
    );
    assert.deepEqual(selectFavoritesWithoutFile(db), []);
    assert.equal(sectionSongCounts(db).favorites, 1);
  });

  test("a streaming-only favorite is listed and counted, and its download is the same song", () => {
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(crush)], 100);
    assert.deepEqual(titles(), ["Glass Tide"]);
    assert.equal(sectionSongCounts(db).favorites, 0);

    save([file("/Music/crush.m4a", "Glass Tide", "crush")]);

    assert.equal(count(), 1);
    assert.equal(sectionSongCounts(db).favorites, 1);
    assert.deepEqual(
      listFavorites(db).map((row) => row.starredAt),
      [100],
    );
  });

  test("unstarring a file's song unstars every file of it, and the count drops", () => {
    const { trackIds } = save([file("/Music/crush.m4a", "Glass Tide", "crush")]);
    setFavorites(db, trackIds, true, 100);
    setFavorites(db, trackIds, false, 200);
    assert.equal(count(), 0);
    assert.deepEqual(selectFavoriteTrackIds(db), []);
    // Deleting it then leaves nothing starred either.
    removeSongs(db, creditSplits(), trackIds, 300);
    assert.equal(count(), 0);
  });

  test("two starred songs that turn out to be one keep one star, at the earlier date", () => {
    const { trackIds } = save([file("/Music/a.m4a", "Touch")]);
    setFavorites(db, trackIds, true, 100);
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(crush)], 200);
    assert.equal(count(), 2);

    // The file is retagged as the video's song: the two songs merge (#2468).
    save([file("/Music/a.m4a", "Glass Tide", "crush")]);

    assert.equal(count(), 1);
    assert.deepEqual(
      listFavorites(db).map((row) => ({ title: row.title, starredAt: row.starredAt })),
      [{ title: "Glass Tide", starredAt: 100 }],
    );
    assert.equal(db.get<{ n: number }>(sql`SELECT count(*) AS n FROM song_stars`).n, 1);
  });
});

describe("migration 0088", () => {
  test("favorites and favorites without a file become one star per song", async () => {
    const old = await openTestDatabase({ through: "0086_songs" });
    const lucky = addTrack(old, { title: "Bright Hour", artist: "Paper Lanterns" });
    old.run(sql`UPDATE tracks SET video_id = 'lucky' WHERE id = ${lucky}`);
    star(old, lucky, 100);
    old.run(sql`UPDATE favorites SET pushed = 1`);
    const keep = (id: string, song: YtSong, at: number, deleted: number, pushed: number) =>
      old.run(sql`INSERT INTO favorites_without_file
          (favorite_id, song, added_at, changed_at, phone_id, deleted, pushed)
        VALUES (${id}, ${stream(song)}, ${at}, ${at}, (SELECT phone_id FROM phone), ${deleted},
          ${pushed})`);
    // The Library song's video, starred before it came in; a song only streamed; an unstar.
    keep(
      "yt:lucky",
      { ...crush, videoId: "lucky", title: "Bright Hour", artists: ["Paper Lanterns"] },
      50,
      0,
      1,
    );
    keep("yt:crush", crush, 200, 0, 0);
    keep("yt:gone", { ...crush, videoId: "gone", title: "Gone" }, 300, 1, 0);

    await migrateTestDatabase(old);

    assert.deepEqual(titles(old), ["Glass Tide", "Bright Hour"]);
    assert.equal(count(old), 2);
    assert.deepEqual(
      listFavorites(old).map((row) => row.starredAt),
      [50],
    );
    const pushed = selectUnpushed(old, 100, () => null).rows.favorites;
    assert.deepEqual(
      pushed
        .map((row) => ({ id: row.id, deleted: row.deleted }))
        .toSorted((a, b) => a.id.localeCompare(b.id)),
      [
        { id: "yt:crush", deleted: false },
        { id: "yt:gone", deleted: true },
        // The Library favorite speaks for the song: the star under its video goes.
        { id: "yt:lucky", deleted: true },
      ],
    );
    assert.equal(
      old.get<{ n: number }>(sql`SELECT count(*) AS n FROM sqlite_master
        WHERE name IN ('star_migration_files', 'star_migration_kept')`).n,
      0,
    );
  });

  test("a song Favorites listed as starred stays starred, whatever tombstone is newer", async () => {
    const old = await openTestDatabase({ through: "0086_songs" });
    const lucky = addTrack(old, { title: "Bright Hour", artist: "Paper Lanterns" });
    old.run(sql`UPDATE tracks SET video_id = 'lucky' WHERE id = ${lucky}`);
    star(old, lucky, 100);
    old.run(sql`UPDATE favorites SET pushed = 1`);
    // Its video's favorite without a file, pulled after and settled onto the starred Track:
    // a tombstone newer than the Library star, which Favorites listed as starred.
    old.run(sql`INSERT INTO favorites_without_file
        (favorite_id, song, added_at, changed_at, phone_id, deleted, pushed)
      VALUES ('yt:lucky', ${writePlaylistEntrySong({
        source: "stream",
        song: { ...crush, videoId: "lucky", title: "Bright Hour", artists: ["Paper Lanterns"] },
      })}, 50, 150, (SELECT phone_id FROM phone), 1, 0)`);

    await migrateTestDatabase(old);

    assert.deepEqual(titles(old), ["Bright Hour"]);
    assert.equal(count(old), 1);
  });
});
