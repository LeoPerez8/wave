/// <reference types="node" />
/** Undo of an import's Replace, here and for the other members. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { EMPTY_SYNC_TABLES, readPullPage, type PlaylistSong } from "@wave/core";
import { eq, sql } from "drizzle-orm";

import {
  addToPlaylist,
  createPlaylist,
  deletePlaylist,
  movePlaylistItem,
  replacePlaylistSongs,
  undoPlaylistReplacements,
} from "./playlists.ts";
import * as schema from "./schema.ts";
import { applyPlaylistPage, selectUnpushedPlaylist } from "./syncRows.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";

const listed = (title: string): PlaylistSong => ({
  source: "unsearched",
  song: { title, artists: ["Night Ferry"], album: null, durationMs: 200_000, artworkUrl: null },
});

let phone: TestDatabase;
/** Another member's phone, which has none of the songs. */
let member: TestDatabase;
/** A collaborative playlist: A, C (a Library song), B, with two addition dates. */
let drive: number;
let playlistSyncId: string;

/** Sends the changes [from] made to the playlist to [to], as the service hands them on. */
const send = (from: TestDatabase, to: TestDatabase, now: number): void => {
  const { rows } = selectUnpushedPlaylist(from, playlistSyncId, 100);
  const page = readPullPage(
    JSON.stringify({ ...EMPTY_SYNC_TABLES, ...rows, cursor: String(now), more: false }),
  );
  assert.ok(page);
  applyPlaylistPage(to, playlistSyncId, page, now);
  for (const table of ["playlists", "playlist_items"])
    from.run(sql.raw(`UPDATE ${table} SET pushed = 1`));
};

const { playlistItems, playlists } = schema;
/** The playlist's entries in order, live and in Timeline: what every member must agree on. */
const entries = (db: TestDatabase, id = 1) => {
  const rows = db
    .select()
    .from(playlistItems)
    .where(eq(playlistItems.playlistId, id))
    .orderBy(playlistItems.orderKey, playlistItems.syncId)
    .all();
  return {
    live: rows.flatMap((row) => (row.deleted ? [] : [[row.syncId, row.addedAt]])),
    removals: rows.flatMap((row) =>
      row.deleted && row.removedAt !== null ? [[row.syncId, row.removedAt]] : [],
    ),
  };
};
beforeEach(async () => {
  phone = await openTestDatabase();
  member = await openTestDatabase();
  drive = createPlaylist(phone, "Drive", [listed("A"), listed("B")], 100).playlistId;
  const trackId = addTrack(phone, { title: "C", artist: "Night Ferry" });
  const [added] = addToPlaylist(phone, drive, [{ source: "library", trackId }], 200).itemIds;
  movePlaylistItem(phone, drive, added!, 1, 300);
  playlistSyncId = phone.select().from(playlists).where(eq(playlists.id, drive)).get()!.syncId;
  for (const db of [phone, member])
    db.insert(schema.collaborations)
      .values({ playlistSyncId, owned: db === phone, members: "[]" })
      .run();
  send(phone, member, 400);
  assert.equal(entries(member).live.length, 3);
});

test("Undo of a replace brings the same entries back in order, for every member too", () => {
  const before = entries(phone);
  const replacement = replacePlaylistSongs(phone, drive, [listed("D"), listed("B")], 500);
  // What a link's import adds after it.
  const { itemIds: later } = addToPlaylist(phone, drive, [listed("E")], 510);
  send(phone, member, 520);
  assert.equal(entries(member).live.length, 3);
  assert.notDeepEqual(entries(member), before);

  const added = [...replacement.added, ...later];
  undoPlaylistReplacements(phone, [{ ...replacement, added }], 600);
  assert.deepEqual(entries(phone), before);
  send(phone, member, 700);
  assert.deepEqual(entries(member), before);
});

test("songs added by hand since a replace stay, at the end, whoever added them", () => {
  const before = entries(phone).live;
  const replacement = replacePlaylistSongs(phone, drive, [listed("D")], 500);
  send(phone, member, 510);
  addToPlaylist(phone, drive, [listed("Mine")], 520);
  send(phone, member, 530);
  addToPlaylist(member, 1, [listed("Theirs")], 540);
  send(member, phone, 550);
  const byHand = entries(phone).live.slice(1);
  assert.equal(byHand.length, 2);

  undoPlaylistReplacements(phone, [replacement], 600);
  assert.deepEqual(entries(phone).live, [...before, ...byHand]);
  send(phone, member, 700);
  assert.deepEqual(entries(member).live, [...before, ...byHand]);
});

test("one Undo takes back two replaces of the same playlist, and skips a deleted one", () => {
  const before = entries(phone);
  const gym = createPlaylist(phone, "Gym", [listed("A")], 400).playlistId;
  const replacements = [
    replacePlaylistSongs(phone, drive, [listed("D")], 500),
    replacePlaylistSongs(phone, gym, [listed("D")], 500),
    replacePlaylistSongs(phone, drive, [listed("E"), listed("D")], 510),
  ];
  deletePlaylist(phone, gym, 520);
  undoPlaylistReplacements(phone, replacements, 600);
  assert.deepEqual(entries(phone), before);
  assert.deepEqual(entries(phone, gym).live, []);
});

test("an entry taken out by a replace and changed since is left as it is", () => {
  const [first, ...rest] = entries(phone).live;
  const replacement = replacePlaylistSongs(phone, drive, [], 500);
  phone
    .update(playlistItems)
    .set({ changedAt: 550 })
    .where(eq(playlistItems.syncId, String(first![0])))
    .run();
  undoPlaylistReplacements(phone, [replacement], 600);
  assert.deepEqual(entries(phone).live, rest);
});
