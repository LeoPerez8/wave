/// <reference types="node" />
import { songSpineEntries, SONG_SORTS, sortSongs } from "@wave/core";
import { eq } from "drizzle-orm";
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import * as schema from "./schema.ts";
import {
  selectAlbumSongCounts,
  selectSongFindTexts,
  selectSongOrder,
  selectSongSummaries,
  selectSongsWithIds,
  selectSongsWithVideos,
} from "./songOrder.ts";
import { addMissingSong, addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";
import { BY_TITLE, trackQuery } from "./tracks.ts";

/** Every song as the Songs list read them before paging: all rows, then Core's sort. */
const everySong = (db: TestDatabase) =>
  trackQuery(db)
    .orderBy(...BY_TITLE)
    .all();

/**
 * A Library with the ties each sort breaks: a title several artists sing, two
 * albums of one name, discs and track numbers (some missing), songs added
 * together, missing songs, a leading article and accents.
 */
const seed = async (): Promise<TestDatabase> => {
  const db = await openTestDatabase();
  const titles = ["Intro", "The Beat", "Écho", "Alone", "123", "Zebra", "alone"];
  const artists = ["Muse", "The Cure", "ABBA", "Ásgeir"];
  const albums = ["Origin", "Disintegration", "Gold"];
  for (let i = 0; i < 90; i++) {
    const track = {
      title: `${titles[i % titles.length]!}`,
      artist: artists[(i * 3) % artists.length]!,
      // Two "Origin" albums: one by each album artist.
      album: albums[(i * 5) % albums.length]!,
      albumArtist: i % 2 === 0 ? "Various" : "Other",
      ...(i % 7 === 0 ? {} : { trackNumber: (i % 4) + 1 }),
      // Added together in six batches over three years, for the date spine.
      addedAt: Date.UTC(2023, 1 + (i % 6) * 5, 10, 12, 0, i % 3),
    };
    const id = i % 11 === 0 ? addMissingSong(db, track) : addTrack(db, track);
    db.update(schema.tracks)
      .set({
        discNumber: i % 5 === 0 ? null : (i % 2) + 1,
        // Unique files, some sorting before others of the same title.
        ...(i % 11 === 0 ? {} : { path: `/Music/${String(89 - i).padStart(2, "0")}-${i}.mp3` }),
      })
      .where(eq(schema.tracks.id, id))
      .run();
  }
  return db;
};

describe("selectSongOrder", () => {
  test("orders the Songs list as sorting every song row did, for every sort", async () => {
    const db = await seed();
    const songs = everySong(db);
    for (const sort of SONG_SORTS) {
      const label = `${sort.key} ${sort.descending ? "descending" : "ascending"}`;
      const sorted = sortSongs(songs, sort);
      const order = selectSongOrder(db, sort);
      assert.equal(order.index?.ids, order.ids);
      for (const [position, id] of order.ids.entries()) {
        assert.equal(order.index?.positions.get(id), position);
        assert.equal(order.index?.missing.has(id), order.missing.includes(id));
      }
      assert.deepEqual(
        order.ids,
        sorted.map((song) => song.id),
        label,
      );
      assert.deepEqual(order.spine, songSpineEntries(sorted, sort), label);
      assert.deepEqual(
        [...order.missing].toSorted((a, b) => a - b),
        songs
          .filter((song) => song.path === null)
          .map((song) => song.id)
          .toSorted((a, b) => a - b),
        label,
      );
    }
  });

  test("an empty Library has an empty order", async () => {
    const db = await openTestDatabase();
    assert.deepEqual(selectSongOrder(db, { key: "title", descending: false }), {
      ids: [],
      spine: [],
      missing: [],
    });
  });
});

describe("selectSongSummaries", () => {
  test("gives what a row shows for each id, in the order asked, leaving out ids gone", async () => {
    const db = await openTestDatabase();
    const airbag = addTrack(db, {
      title: "Airbag",
      artist: "Radiohead",
      durationMs: 284_000,
      artworkHash: "ok",
      explicit: "explicit",
    });
    const gone = addMissingSong(db, { title: "Gone", artist: "Nobody" });
    const [goneRow, airbagRow] = selectSongsWithIds(db, [gone, airbag]);
    assert.deepEqual(selectSongSummaries(db, [gone, 999, airbag]), [
      {
        id: gone,
        title: "Gone",
        artist: "Nobody",
        durationMs: 180_000,
        thumbPath: null,
        hasFile: false,
        explicit: "unknown",
        albumId: goneRow?.albumId,
        artistId: goneRow?.artistIds[0],
        fixable: true,
      },
      {
        id: airbag,
        title: "Airbag",
        artist: "Radiohead",
        durationMs: 284_000,
        thumbPath: "/covers/ok.thumb.jpg",
        hasFile: true,
        explicit: "explicit",
        albumId: airbagRow?.albumId,
        artistId: airbagRow?.artistIds[0],
        fixable: true,
      },
    ]);
  });

  test("says Fix Song has nothing to do for a song with every tag it looks up", async () => {
    const db = await openTestDatabase();
    const tagged = {
      title: "Airbag",
      hasLyrics: true,
      genre: "Rock",
      year: 1997,
      trackNumber: 1,
      artworkHash: "ok-computer",
    };
    const complete = addTrack(db, { ...tagged, explicit: "clean" });
    const noGenre = addTrack(db, {
      ...tagged,
      title: "Lucky",
      genre: undefined,
      explicit: "clean",
    });
    const noCover = addTrack(db, {
      ...tagged,
      title: "Let Down",
      artworkHash: undefined,
      explicit: "clean",
    });
    assert.deepEqual(
      selectSongSummaries(db, [complete, noGenre, noCover]).map((song) => song.fixable),
      [false, true, true],
    );
  });
});

describe("selectSongsWithIds", () => {
  test("gives full song rows, missing songs too, in the order asked", async () => {
    const db = await seed();
    const songs = everySong(db);
    const ids = [songs[40]!.id, songs[0]!.id, 12_345, songs[11]!.id];
    assert.deepEqual(selectSongsWithIds(db, ids), [songs[40], songs[0], songs[11]]);
  });
});

describe("selectSongsWithVideos", () => {
  test("returns downloaded Library copies by video id and leaves out missing songs", async () => {
    const db = await openTestDatabase();
    const downloaded = addTrack(db, { title: "Downloaded", artist: "Artist", album: "Album" });
    const missing = addMissingSong(db, { title: "Missing", artist: "Artist", album: "Album" });
    db.update(schema.tracks)
      .set({ videoId: "video-1" })
      .where(eq(schema.tracks.id, downloaded))
      .run();
    db.update(schema.tracks).set({ videoId: "video-2" }).where(eq(schema.tracks.id, missing)).run();

    const result = selectSongsWithVideos(db, ["video-1", "video-2", "video-1"]);
    assert.equal(result.get("video-1")?.id, downloaded);
    assert.equal(result.has("video-2"), false);
    assert.equal(result.size, 1);
  });
});

describe("selectSongFindTexts", () => {
  test("gives what finds each song, missing songs too: its title, artist credit and album", async () => {
    const db = await openTestDatabase();
    const airbag = addTrack(db, { title: "Airbag", artist: "Radiohead", album: "OK Computer" });
    const gone = addMissingSong(db, { title: "Gone", artist: "Nobody", album: "Lost" });
    const texts = new Map(selectSongFindTexts(db, null).texts);
    assert.equal(texts.size, 2);
    assert.deepEqual(texts.get(airbag), {
      title: "Airbag",
      artist: "Radiohead",
      album: "OK Computer",
    });
    assert.deepEqual(texts.get(gone), { title: "Gone", artist: "Nobody", album: "Lost" });
  });

  test("an empty Library has nothing to find", async () => {
    assert.equal(selectSongFindTexts(await openTestDatabase(), null).texts.length, 0);
  });

  test("goes on from the last song read, each song once", async () => {
    const db = await seed();
    const read: number[] = [];
    let after: number | null = null;
    do {
      const slice: ReturnType<typeof selectSongFindTexts> = selectSongFindTexts(db, after, 40);
      assert.ok(slice.texts.length <= 40);
      read.push(...slice.texts.map(([id]) => id));
      after = slice.next;
    } while (after !== null);
    assert.deepEqual(
      read,
      [...new Set(everySong(db).map(({ id }) => id))].sort((a, b) => a - b),
    );
  });
});

describe("selectAlbumSongCounts", () => {
  test("gives each album asked its song count, and its song when it holds one", async () => {
    const db = await openTestDatabase();
    const single = addTrack(db, { title: "Only", artist: "Muse", album: "Single" });
    const first = addTrack(db, { title: "One", artist: "Muse", album: "LP" });
    addMissingSong(db, { title: "Two", artist: "Muse", album: "LP" });
    const [singleRow, lpRow] = selectSongsWithIds(db, [single, first]);
    const counts = selectAlbumSongCounts(db, [singleRow!.albumId, lpRow!.albumId, 999]);
    assert.equal(counts.size, 2);
    assert.equal(counts.get(singleRow!.albumId)?.songCount, 1);
    assert.equal(counts.get(singleRow!.albumId)?.song?.id, single);
    assert.deepEqual(counts.get(lpRow!.albumId), { songCount: 2, song: undefined });
  });

  test("asks nothing for no albums", async () => {
    assert.equal(selectAlbumSongCounts(await openTestDatabase(), []).size, 0);
  });
});
