/**
 * #2482: the Playlists section's read of every live entry, and the writes behind its buttons:
 * the mark that a video is gone, Search Again and Find, each stamped so it syncs.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import {
  markedVideoGone,
  playlistHealth,
  playlistHealthEntry,
  readPlaylistEntrySong,
  type YtAlbumSong,
} from "@wave/core";
import { eq } from "drizzle-orm";

import {
  markEntriesVideoGone,
  replaceGoneEntry,
  searchEntriesAgain,
  selectPlaylistHealthRows,
  unmarkEntriesVideoGone,
} from "./playlistHealth.ts";
import { createPlaylist, deletePlaylist, removePlaylistItems } from "./playlists.ts";
import * as schema from "./schema.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";

const yt = (videoId: string, fields: Partial<YtAlbumSong> = {}): YtAlbumSong => ({
  videoId,
  title: "Like A Villain",
  artists: ["Bad Omens"],
  album: "The Death Of Peace Of Mind",
  albumId: null,
  durationMs: 250_000,
  artworkUrl: null,
  explicit: false,
  videoType: "MUSIC_VIDEO_TYPE_ATV",
  ...fields,
});
const notFound = {
  title: "Lost",
  artists: ["Nobody"],
  album: null,
  durationMs: 180_000,
  artworkUrl: "cover",
  reason: "notFound" as const,
};

let db: TestDatabase;
beforeEach(async () => {
  db = await openTestDatabase();
});

const entry = (itemId: number) =>
  db.select().from(schema.playlistItems).where(eq(schema.playlistItems.id, itemId)).get()!;

const itemIds = (playlistId: number): number[] =>
  db
    .select({ id: schema.playlistItems.id })
    .from(schema.playlistItems)
    .where(eq(schema.playlistItems.playlistId, playlistId))
    .all()
    .map((row) => row.id);

describe("selectPlaylistHealthRows", () => {
  test("reads every live entry of every live playlist, Library tracks with their title", () => {
    const track = addTrack(db, { title: "Aerials", artist: "System Of A Down" });
    const { playlistId } = createPlaylist(
      db,
      "Mix",
      [
        { source: "library", trackId: track },
        { source: "stream", song: yt("a") },
        { source: "unavailable", song: notFound },
      ],
      1,
    );
    const removed = createPlaylist(db, "Removed", [{ source: "stream", song: yt("b") }], 1);
    removePlaylistItems(db, removed.playlistId, itemIds(removed.playlistId), 2);
    const gone = createPlaylist(db, "Gone", [{ source: "stream", song: yt("c") }], 1);
    deletePlaylist(db, gone.playlistId, 2);
    const rows = selectPlaylistHealthRows(db);
    assert.deepEqual(
      rows.map((row) => row.id),
      itemIds(playlistId),
    );
    assert.equal(rows[0]?.title, "Aerials");
    assert.equal(rows[0]?.playlistName, "Mix");
    const health = playlistHealth(rows.flatMap((row) => playlistHealthEntry(row) ?? []));
    assert.deepEqual(health.ids.notFound, [itemIds(playlistId)[2]]);
    assert.deepEqual(health.ids.onlineOnly, [itemIds(playlistId)[1]]);
  });
});

describe("a video YouTube says is gone", () => {
  test("marks every live entry holding it, stamped to sync, once", () => {
    const one = createPlaylist(db, "One", [{ source: "stream", song: yt("gone") }], 1);
    const two = createPlaylist(
      db,
      "Two",
      [
        { source: "stream", song: yt("gone") },
        { source: "stream", song: yt("fine", { title: "Other" }) },
      ],
      1,
    );
    const written = markEntriesVideoGone(db, "gone", 10);
    assert.equal(written.changed, 2);
    assert.deepEqual(new Set(written.playlistIds), new Set([one.playlistId, two.playlistId]));
    const [first] = itemIds(one.playlistId);
    const [second, fine] = itemIds(two.playlistId);
    assert.equal(markedVideoGone(entry(first!).ytSong), true);
    assert.equal(markedVideoGone(entry(second!).ytSong), true);
    assert.equal(markedVideoGone(entry(fine!).ytSong), false);
    assert.equal(entry(first!).pushed, false);
    assert.equal(entry(first!).changedAt >= 10, true);
    assert.equal(markEntriesVideoGone(db, "gone", 11).changed, 0);
    const health = playlistHealth(
      selectPlaylistHealthRows(db).flatMap((row) => playlistHealthEntry(row) ?? []),
    );
    assert.deepEqual(health.ids.unavailable, [first, second]);
  });

  test("loses the mark when it plays after all", () => {
    const { playlistId } = createPlaylist(db, "One", [{ source: "stream", song: yt("v") }], 1);
    const [id] = itemIds(playlistId);
    const stored = entry(id!).ytSong;
    markEntriesVideoGone(db, "v", 10);
    assert.equal(unmarkEntriesVideoGone(db, "v", 11).changed, 1);
    assert.deepEqual(JSON.parse(entry(id!).ytSong!), JSON.parse(stored!));
  });

  test("Find puts another version in the entry's place, which clears the mark", () => {
    const { playlistId } = createPlaylist(db, "One", [{ source: "stream", song: yt("v") }], 1);
    const [id] = itemIds(playlistId);
    markEntriesVideoGone(db, "v", 10);
    const from = entry(id!).ytSong!;
    const other = yt("w", { durationMs: 251_000 });
    assert.deepEqual(replaceGoneEntry(db, id!, from, other, 20), {
      changed: 1,
      playlistIds: [playlistId],
    });
    const now = entry(id!);
    assert.equal(markedVideoGone(now.ytSong), false);
    const stored = readPlaylistEntrySong(now.ytSong!);
    assert.equal(stored?.source === "stream" ? stored.song.videoId : null, "w");
    assert.equal(now.deleted, false);
    // Changed since it was read: nothing happens.
    assert.equal(replaceGoneEntry(db, id!, from, other, 30).changed, 0);
  });

  test("Find removes the entry when its playlist holds that version already", () => {
    const { playlistId } = createPlaylist(
      db,
      "One",
      [
        { source: "stream", song: yt("v") },
        { source: "stream", song: yt("w", { title: "Kept" }) },
      ],
      1,
    );
    const [id, kept] = itemIds(playlistId);
    markEntriesVideoGone(db, "v", 10);
    replaceGoneEntry(db, id!, entry(id!).ytSong!, yt("w"), 20);
    assert.equal(entry(id!).deleted, true);
    assert.equal(entry(kept!).deleted, false);
  });
});

describe("Search Again", () => {
  test("makes the entries not found unsearched again, for the background fill", () => {
    const { playlistId } = createPlaylist(
      db,
      "One",
      [
        { source: "unavailable", song: notFound },
        { source: "unavailable", song: { ...notFound, title: "Local", reason: "localFile" } },
        { source: "stream", song: yt("v") },
      ],
      1,
    );
    const ids = itemIds(playlistId);
    const written = searchEntriesAgain(db, ids, 10);
    assert.deepEqual(written, { changed: 1, playlistIds: [playlistId] });
    const { reason: _reason, ...listed } = notFound;
    assert.deepEqual(readPlaylistEntrySong(entry(ids[0]!).ytSong!), {
      source: "unsearched",
      song: listed,
    });
    assert.equal(readPlaylistEntrySong(entry(ids[1]!).ytSong!)?.source, "unavailable");
    assert.equal(entry(ids[0]!).pushed, false);
  });
});
