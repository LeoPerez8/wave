/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { normalizeTrack, ytFavoriteWithoutFile, type YtSong } from "@wave/core";
import { eq, sql } from "drizzle-orm";

import type { IndexedTrack } from "../types.ts";
import { libraryCounts, libraryScale, sectionSongCounts } from "./counts.ts";
import { creditSplits } from "./credits.ts";
import { listFavoriteEntries } from "./favoritesList.ts";
import { addFavoritesWithoutFile, removeFavoritesWithoutFile } from "./favoritesWithoutFile.ts";
import { removeSongs } from "./missingSongs.ts";
import { listFavorites, setFavorites } from "./playHistory.ts";
import { saveBatch } from "./save.ts";
import * as schema from "./schema.ts";
import {
  addTrack,
  openTestDatabase,
  star,
  traceQueries,
  type TestDatabase,
} from "./testDatabase.ts";

let db: TestDatabase;

beforeEach(async () => {
  db = await openTestDatabase();
});

describe("libraryCounts", () => {
  test("an empty library counts zero everywhere", () => {
    assert.deepEqual(libraryCounts(db), {
      playlists: 0,
      artists: 0,
      albums: 0,
      songs: 0,
      genres: 0,
      favorites: 0,
    });
  });

  test("counts what each Library list shows", () => {
    const airbag = addTrack(db, { title: "Airbag", album: "OK Computer", artist: "Radiohead" });
    addTrack(db, { title: "Karma Police", album: "OK Computer", artist: "Radiohead" });
    const joga = addTrack(db, { title: "Jóga", album: "Homogenic", artist: "Björk" });
    // A compilation: its album artist is listed under Artists too.
    addTrack(db, { title: "Hey", album: "Compilation", artist: "Pixies", albumArtist: "Various" });
    // An artist left without songs (pruned by the next scan) isn't counted.
    db.insert(schema.artists).values({ key: "Gone", name: "Gone", sort: "gone" }).run();

    const rock = db
      .insert(schema.genres)
      .values({ key: "rock", name: "Rock", sort: "rock" })
      .returning()
      .get().id;
    db.update(schema.tracks).set({ genreId: rock }).where(eq(schema.tracks.id, airbag)).run();
    db.update(schema.tracks).set({ genreId: rock }).where(eq(schema.tracks.id, joga)).run();
    // A genre without songs isn't listed.
    db.insert(schema.genres).values({ key: "jazz", name: "Jazz", sort: "jazz" }).run();

    star(db, airbag, 1);
    star(db, joga, 2);

    db.insert(schema.playlists)
      .values({ name: "Drive", createdAt: 0, updatedAt: 0, changedAt: 0 })
      .run();
    db.insert(schema.playlists)
      .values({ name: "Empty", createdAt: 0, updatedAt: 0, changedAt: 0 })
      .run();

    assert.deepEqual(libraryCounts(db), {
      playlists: 2,
      artists: 4,
      albums: 3,
      songs: 4,
      genres: 1,
      favorites: 2,
    });
  });
});

describe("the Favorites count", () => {
  const ytSong = (videoId: string, title: string): YtSong => ({
    videoId,
    title,
    artists: ["Daft Punk"],
    album: "Random Access Memories",
    durationMs: 300_000,
    artworkUrl: null,
    explicit: false,
  });
  const download = (title: string, videoId: string): IndexedTrack => ({
    ...normalizeTrack({
      path: `/Music/Daft Punk/${title}.m4a`,
      title,
      artist: "Daft Punk",
      album: "Random Access Memories",
      durationMs: 300_000,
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
  const save = (track: IndexedTrack, now: number): void => {
    saveBatch(db, creditSplits(), [track], [], [], now);
  };
  const trackOf = (videoId: string): number =>
    db.get<{ id: number }>(sql`SELECT id FROM tracks WHERE video_id = ${videoId}`)?.id ?? -1;

  /** Library › Favorites' count, checked against the list it counts. */
  const favoritesCount = (): number => {
    const { favorites } = libraryCounts(db);
    assert.equal(favorites, listFavoriteEntries(db).length);
    return favorites;
  };

  test("a downloaded favorite whose download is removed stays counted, streaming only", () => {
    save(download("Instant Crush", "crush"), 100);
    setFavorites(db, [trackOf("crush")], true, 200);
    assert.equal(favoritesCount(), 1);

    removeSongs(db, creditSplits(), [trackOf("crush")], 1_000);

    assert.equal(favoritesCount(), 1);
    // The long-press menu queues the Library's starred songs, and none is left.
    assert.equal(sectionSongCounts(db).favorites, listFavorites(db).length);
    assert.equal(sectionSongCounts(db).favorites, 0);
  });

  test("downloading it again counts it once", () => {
    save(download("Instant Crush", "crush"), 100);
    setFavorites(db, [trackOf("crush")], true, 200);
    removeSongs(db, creditSplits(), [trackOf("crush")], 1_000);

    save(download("Instant Crush", "crush"), 2_000);

    assert.equal(favoritesCount(), 1);
    assert.equal(sectionSongCounts(db).favorites, 1);
  });

  test("counts favorites without a file as the list shows them", () => {
    const touch = addTrack(db, { title: "Touch" });
    setFavorites(db, [touch], true, 100);
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("crush", "Instant Crush"))], 200);
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("beyond", "Beyond"))], 300);
    assert.equal(favoritesCount(), 3);
    assert.equal(sectionSongCounts(db).favorites, 1);
  });

  test("a favorite without a file the Library's starred song already is counts once", () => {
    const lucky = addTrack(db, { title: "Lucky" });
    db.run(sql`UPDATE tracks SET video_id = 'lucky' WHERE id = ${lucky}`);
    const airbag = addTrack(db, { title: "Airbag" });
    const key =
      db.get<{ key: string }>(sql`SELECT recording_key AS key FROM tracks WHERE id = ${airbag}`)
        ?.key ?? "";
    setFavorites(db, [lucky, airbag], true, 100);
    // As the Wave account can send them: stars of the same songs from before they came in.
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("lucky", "Lucky"))], 50);
    addFavoritesWithoutFile(
      db,
      [{ id: key, song: { source: "stream", song: ytSong("airbag", "Airbag") } }],
      60,
    );
    assert.equal(favoritesCount(), 2);
  });

  test("two favorites without a file of one video count once", () => {
    addFavoritesWithoutFile(
      db,
      [{ id: "rk:crush", song: { source: "stream", song: ytSong("crush", "Instant Crush") } }],
      100,
    );
    // As the Wave account can send it: another phone starred the video.
    db.run(sql`INSERT INTO favorites_without_file (favorite_id, song, added_at, changed_at, phone_id, deleted, pushed)
      SELECT 'yt:crush', song, 200, 200, phone_id, 0, 1 FROM favorites_without_file WHERE favorite_id = 'rk:crush'`);
    assert.equal(favoritesCount(), 1);
  });

  test("an unsearched favorite without a file kept under a video counts", () => {
    addFavoritesWithoutFile(
      db,
      [
        {
          id: "yt:crush",
          song: {
            source: "unsearched",
            song: {
              title: "Instant Crush",
              artists: ["Daft Punk"],
              album: null,
              durationMs: null,
              artworkUrl: null,
            },
          },
        },
      ],
      100,
    );
    assert.equal(favoritesCount(), 1);
  });

  test("finds the starred Library songs from the stars, not by walking the Library's songs", () => {
    // The Library opens on this count: a large Library with a few stars reads the stars.
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("crush", "Instant Crush"))], 100);
    const { queries } = traceQueries(db, () => libraryCounts(db));
    const plan = queries.flatMap((query) => query.plan).join("\n");
    assert.doesNotMatch(
      plan,
      /tracks USING (COVERING )?INDEX \w+ \((video_id|recording_key)>\?\)/,
      plan,
    );
  });

  test("unstarring takes it out of the count", () => {
    const touch = addTrack(db, { title: "Touch" });
    setFavorites(db, [touch], true, 100);
    addFavoritesWithoutFile(db, [ytFavoriteWithoutFile(ytSong("crush", "Instant Crush"))], 200);
    assert.equal(favoritesCount(), 2);

    removeFavoritesWithoutFile(db, ["yt:crush"], 300);
    assert.equal(favoritesCount(), 1);
    setFavorites(db, [touch], false, 400);
    assert.equal(favoritesCount(), 0);
    assert.equal(sectionSongCounts(db).favorites, 0);
  });
});

describe("sectionSongCounts", () => {
  test("counts the songs each Library entry's menu acts on", () => {
    const airbag = addTrack(db, { title: "Airbag", album: "OK Computer", artist: "Radiohead" });
    addTrack(db, { title: "Karma Police", album: "OK Computer", artist: "Radiohead" });
    const joga = addTrack(db, { title: "Jóga", album: "Homogenic", artist: "Björk", genre: "Pop" });
    // Listed under Pixies and under Various, but queued once.
    addTrack(db, { title: "Hey", album: "Compilation", artist: "Pixies", albumArtist: "Various" });
    star(db, joga, 1);

    const drive = db
      .insert(schema.playlists)
      .values({ name: "Drive", createdAt: 0, updatedAt: 0, changedAt: 0 })
      .returning()
      .get().id;
    db.insert(schema.playlists)
      .values({ name: "Empty", createdAt: 0, updatedAt: 0, changedAt: 0 })
      .run();
    // A playlist holding a song twice plays it twice.
    for (const [position, trackId] of [airbag, airbag, joga].entries()) {
      db.insert(schema.playlistItems)
        .values({ playlistId: drive, trackId, orderKey: `a${position}`, addedAt: 0, changedAt: 0 })
        .run();
    }
    // The section queues a playlist's Library songs only, so a YT Music entry isn't counted.
    db.insert(schema.playlistItems)
      .values({
        playlistId: drive,
        ytSong: JSON.stringify({ videoId: "a", title: "Lucky", artists: ["Radiohead"] }),
        orderKey: "a3",
        changedAt: 0,
        addedAt: 0,
      })
      .run();

    assert.deepEqual(sectionSongCounts(db), {
      playlists: 3,
      artists: 4,
      albums: 4,
      songs: 4,
      // Only Jóga has a genre.
      genres: 1,
      favorites: 1,
    });
  });
});

describe("libraryScale", () => {
  const playlist = (name: string, deleted = false): number =>
    db
      .insert(schema.playlists)
      .values({ name, createdAt: 0, updatedAt: 0, changedAt: 0, deleted })
      .returning()
      .get().id;
  const item = (playlistId: number, trackId: number, orderKey: string, deleted = false): void => {
    db.insert(schema.playlistItems)
      .values({ playlistId, trackId, orderKey, addedAt: 0, changedAt: 0, deleted })
      .run();
  };
  const play = (trackId: number, startedAt: number): void => {
    db.insert(schema.playEvents)
      .values({ trackId, startedAt, listenedMs: 1_000, endReason: "completed", counted: true })
      .run();
  };

  test("an empty library has no scale", () => {
    assert.deepEqual(libraryScale(db), {
      tracks: 0,
      playlists: 0,
      playlistItems: 0,
      largestPlaylist: 0,
      playEvents: 0,
    });
  });

  test("measures what a performance run reports: songs, playlists, entries and plays", () => {
    const airbag = addTrack(db, { title: "Airbag", album: "OK Computer", artist: "Radiohead" });
    const joga = addTrack(db, { title: "Jóga", album: "Homogenic", artist: "Björk" });
    const drive = playlist("Drive");
    const short = playlist("Short");
    const gone = playlist("Gone", true);
    item(drive, airbag, "a0");
    item(drive, joga, "a1");
    item(drive, airbag, "a2");
    // A removed entry and a deleted playlist's entries aren't in any playlist the owner sees.
    item(drive, joga, "a3", true);
    item(short, joga, "a0");
    item(gone, joga, "a0");
    item(gone, airbag, "a1");
    item(gone, airbag, "a2");
    item(gone, airbag, "a3");
    play(airbag, 1);
    play(airbag, 2);
    play(joga, 3);

    assert.deepEqual(libraryScale(db), {
      tracks: 2,
      playlists: 2,
      playlistItems: 4,
      largestPlaylist: 3,
      playEvents: 3,
    });
  });
});
