/**
 * #2480: the searches for music videos' originals the index keeps, the entries and Library
 * files searched, and a playlist entry swapped for its original (and back with Undo), stamped so
 * it syncs and keeping its id, place, date and adder.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import {
  EMPTY_SYNC_TABLES,
  entryMusicVideos,
  libraryHealth,
  readPullPage,
  entrySwapsDue,
  readEntrySwapMark,
  readPlaylistYtSong,
  swapsNewestFirst,
  undoEntrySwap,
  type YtAlbumSong,
} from "@wave/core";
import { eq, sql } from "drizzle-orm";

import { createPlaylist, deletePlaylist, removePlaylistItems } from "./playlists.ts";
import * as schema from "./schema.ts";
import { applyPulledPage, selectUnpushed } from "./syncRows.ts";
import { selectLibraryHealthSongs } from "./tracks.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";
import {
  keepOriginalSearch,
  selectEntrySwaps,
  selectLibraryVideos,
  selectOriginalSearches,
  selectVideoEntries,
  swapEntries,
  undoEntrySwapWrite,
} from "./videoOriginals.ts";

const yt = (videoId: string, fields: Partial<YtAlbumSong> = {}): YtAlbumSong => ({
  videoId,
  title: "Like A Villain",
  artists: ["Bad Omens"],
  album: null,
  albumId: null,
  durationMs: 250_000,
  artworkUrl: null,
  explicit: false,
  ...fields,
});
const omv = yt("omv", {
  title: "Like A Villain (Official Video)",
  videoType: "MUSIC_VIDEO_TYPE_OMV",
});
const ugc = yt("ugc", { title: "Just Pretend", videoType: "MUSIC_VIDEO_TYPE_UGC" });
const song = yt("atv", { title: "Artificial Suicide", videoType: "MUSIC_VIDEO_TYPE_ATV" });
const original = yt("orig", {
  album: "The Death Of Peace Of Mind",
  durationMs: 238_000,
  videoType: "MUSIC_VIDEO_TYPE_ATV",
});

let db: TestDatabase;
beforeEach(async () => {
  db = await openTestDatabase();
});

const entryRow = (itemId: number) =>
  db.select().from(schema.playlistItems).where(eq(schema.playlistItems.id, itemId)).get()!;

const itemIds = (playlistId: number): number[] =>
  db
    .select({ id: schema.playlistItems.id })
    .from(schema.playlistItems)
    .where(eq(schema.playlistItems.playlistId, playlistId))
    .all()
    .map((row) => row.id);

describe("searches for originals", () => {
  test("keep the original found, or the miss with its date, by video", () => {
    keepOriginalSearch(db, "omv", 10, null);
    keepOriginalSearch(db, "ugc", 11, original);
    keepOriginalSearch(db, "omv", 20, original);
    assert.deepEqual(
      selectOriginalSearches(db),
      new Map([
        ["omv", { at: 20, found: original }],
        ["ugc", { at: 11, found: original }],
      ]),
    );
  });

  test("look at live entries holding a music video, and Library files that are one", () => {
    const { playlistId } = createPlaylist(
      db,
      "Mix",
      [omv, ugc, song].map((s) => ({ source: "stream" as const, song: s })),
      1,
    );
    const removed = createPlaylist(db, "Removed", [{ source: "stream", song: omv }], 1);
    removePlaylistItems(db, removed.playlistId, itemIds(removed.playlistId), 2);
    const gone = createPlaylist(db, "Gone", [{ source: "stream", song: omv }], 1);
    deletePlaylist(db, gone.playlistId, 2);
    const entries = selectVideoEntries(db);
    assert.deepEqual(
      entries.map((entry) => entry.itemId),
      itemIds(playlistId).slice(0, 2),
    );
    assert.deepEqual(
      entryMusicVideos(entries).map((video) => video.videoId),
      ["omv", "ugc"],
    );

    const video = addTrack(db, {
      title: "Toxicity",
      artist: "System Of A Down",
      album: "Unknown Album",
    });
    const audio = addTrack(db, { title: "Aerials", artist: "System Of A Down" });
    const plain = addTrack(db, { title: "Chop Suey!", artist: "System Of A Down" });
    db.run(sql`UPDATE tracks SET video_id = 'tox', video_type = 'video' WHERE id = ${video}`);
    db.run(sql`UPDATE tracks SET video_id = 'aer', video_type = 'song' WHERE id = ${audio}`);
    db.run(sql`UPDATE tracks SET video_id = 'chop' WHERE id = ${plain}`);
    assert.deepEqual(selectLibraryVideos(db), [
      {
        trackId: video,
        videoId: "tox",
        title: "Toxicity",
        artists: ["System Of A Down"],
        album: null,
        durationMs: 180_000,
      },
    ]);
  });
});

describe("Library Health's Music Videos", () => {
  test("counts a Library music video once the search found its original, from the index alone", () => {
    const video = addTrack(db, {
      title: "Toxicity",
      artist: "System Of A Down",
      album: "Unknown Album",
    });
    const audio = addTrack(db, { title: "Aerials", artist: "System Of A Down" });
    const waiting = addTrack(db, { title: "B.Y.O.B.", artist: "System Of A Down" });
    db.run(sql`UPDATE tracks SET video_id = 'tox', video_type = 'video' WHERE id = ${video}`);
    db.run(sql`UPDATE tracks SET video_id = 'aer', video_type = 'song' WHERE id = ${audio}`);
    db.run(sql`UPDATE tracks SET video_id = 'byob', video_type = 'omv' WHERE id = ${waiting}`);
    keepOriginalSearch(db, "tox", 10, original);
    keepOriginalSearch(db, "aer", 10, original);
    keepOriginalSearch(db, "byob", 10, null);
    const songs = selectLibraryHealthSongs(db);
    assert.deepEqual(libraryHealth(songs).counts.videos.ids, [video]);
    const [read] = selectLibraryHealthSongs(db, [video]);
    assert.deepEqual(readPlaylistYtSong(read?.original ?? ""), original);
    assert.equal(read?.videoType, "video");
  });
});

describe("an entry swapped on its own", () => {
  const swapAll = (now: number) => {
    const searches = new Map([["omv", { at: 1, found: original }]]);
    return swapEntries(db, entrySwapsDue(selectVideoEntries(db), searches, now), now);
  };

  test("holds the original, keeping its id, place, date and adder, stamped to sync", () => {
    const { playlistId } = createPlaylist(
      db,
      "Mix",
      [omv, song].map((s) => ({ source: "stream" as const, song: s })),
      100,
    );
    const [itemId] = itemIds(playlistId);
    db.update(schema.playlistItems)
      .set({ addedBy: "friend@example.com", pushed: true })
      .where(eq(schema.playlistItems.id, itemId!))
      .run();
    const before = entryRow(itemId!);

    assert.deepEqual(swapAll(5_000), { swapped: 1, playlistIds: [playlistId] });
    const after = entryRow(itemId!);
    assert.equal(readPlaylistYtSong(after.ytSong!)?.videoId, "orig");
    assert.equal(after.matchTitle, "like a villain");
    for (const kept of ["syncId", "orderKey", "addedAt", "addedBy", "playlistId"] as const)
      assert.equal(after[kept], before[kept]);
    assert.equal(after.pushed, false);
    assert.equal(after.changedAt, before.changedAt + 1);
    // Swapped once: the entry holds the original now, and nothing is left to swap.
    assert.deepEqual(swapAll(6_000), { swapped: 0, playlistIds: [] });

    const swaps = selectEntrySwaps(db);
    assert.deepEqual(swaps, [
      {
        entry: before.syncId,
        playlistId,
        playlistName: "Mix",
        video: omv,
        original,
        at: 5_000,
      },
    ]);
  });

  test("leaves an entry changed since it was read", () => {
    const { playlistId } = createPlaylist(db, "Mix", [{ source: "stream", song: omv }], 100);
    const due = entrySwapsDue(
      selectVideoEntries(db),
      new Map([["omv", { at: 1, found: original }]]),
      5,
    );
    removePlaylistItems(db, playlistId, itemIds(playlistId), 3);
    assert.deepEqual(swapEntries(db, due, 5), { swapped: 0, playlistIds: [] });
  });

  test("Undo brings the video back to the same entry, marked so it's never swapped again", () => {
    const { playlistId } = createPlaylist(db, "Mix", [{ source: "stream", song: omv }], 100);
    swapAll(5_000);
    const [swap] = swapsNewestFirst(selectEntrySwaps(db));
    const undo = undoEntrySwap(swap!);
    assert.deepEqual(undoEntrySwapWrite(db, undo.entry, undo.ytSong, 7_000), {
      swapped: 1,
      playlistIds: [playlistId],
    });
    const after = entryRow(itemIds(playlistId)[0]!);
    assert.deepEqual(readPlaylistYtSong(after.ytSong!), omv);
    assert.deepEqual(readEntrySwapMark(after.ytSong!), { kind: "undone" });
    assert.equal(after.syncId, swap!.entry);
    assert.equal(after.pushed, false);
    assert.deepEqual(selectEntrySwaps(db), []);
    assert.deepEqual(swapAll(8_000), { swapped: 0, playlistIds: [] });
    // Undone already: a second Undo changes nothing.
    assert.deepEqual(undoEntrySwapWrite(db, undo.entry, undo.ytSong, 9_000), {
      swapped: 0,
      playlistIds: [],
    });
  });

  test("a swap in a deleted playlist isn't listed", () => {
    const { playlistId } = createPlaylist(db, "Mix", [{ source: "stream", song: omv }], 100);
    swapAll(5_000);
    deletePlaylist(db, playlistId, 6_000);
    assert.deepEqual(selectEntrySwaps(db), []);
  });

  test("an Undo holds against a later swap from a phone that hadn't heard of it", async () => {
    // Phone A and phone B hold the same entry; A swaps it and the owner undoes it there, while B,
    // not having pulled A's changes yet, swaps the entry later.
    const send = (from: TestDatabase, to: TestDatabase, now: number) => {
      const rows = selectUnpushed(from, 100, () => null).rows;
      const page = readPullPage(
        JSON.stringify({ ...EMPTY_SYNC_TABLES, ...rows, cursor: "1", more: false }),
      );
      assert.ok(page);
      applyPulledPage(to, page, new Map(), now);
    };
    const swapOn = (phone: TestDatabase, now: number) =>
      swapEntries(
        phone,
        entrySwapsDue(
          selectVideoEntries(phone),
          new Map([["omv", { at: 1, found: original }]]),
          now,
        ),
        now,
      );
    const phoneA = db;
    const phoneB = await openTestDatabase();
    createPlaylist(phoneA, "Mix", [{ source: "stream", song: omv }], 100);
    send(phoneA, phoneB, 200);
    phoneA.update(schema.playlistItems).set({ pushed: true }).run();
    phoneA.update(schema.playlists).set({ pushed: true }).run();

    swapOn(phoneA, 5_000);
    const [swap] = selectEntrySwaps(phoneA);
    const undo = undoEntrySwap(swap!);
    undoEntrySwapWrite(phoneA, undo.entry, undo.ytSong, 7_000);
    assert.equal(swapOn(phoneB, 9_000).swapped, 1);

    send(phoneA, phoneB, 10_000);
    send(phoneB, phoneA, 10_000);
    for (const phone of [phoneA, phoneB]) {
      const entries = phone
        .select({ ytSong: schema.playlistItems.ytSong })
        .from(schema.playlistItems)
        .all();
      assert.equal(entries.length, 1);
      const held = entries[0]!.ytSong!;
      assert.deepEqual(readEntrySwapMark(held), { kind: "undone" });
      assert.deepEqual(readPlaylistYtSong(held), omv);
      assert.deepEqual(selectEntrySwaps(phone), []);
    }
  });

  test("syncs: another phone (or member) gets the original, with the video kept for Undo", async () => {
    createPlaylist(db, "Mix", [{ source: "stream", song: omv }], 100);
    swapAll(5_000);
    const rows = selectUnpushed(db, 100, () => null).rows;
    const other = await openTestDatabase();
    const page = readPullPage(
      JSON.stringify({ ...EMPTY_SYNC_TABLES, ...rows, cursor: "1", more: false }),
    );
    assert.ok(page);
    applyPulledPage(other, page, new Map(), 6_000);
    const [swap] = selectEntrySwaps(other);
    assert.equal(swap?.original.videoId, "orig");
    assert.deepEqual(swap?.video, omv);
  });
});
