/// <reference types="node" />
/** Undo of an import's Replace and of forgetting Graveyard songs, here and for the other members. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { EMPTY_SYNC_TABLES, mergeTableRows, readPullPage, type PlaylistSong } from "@wave/core";
import { eq, sql } from "drizzle-orm";

import {
  addToPlaylist,
  createPlaylist,
  deletePlaylist,
  forgetGraveyardItems,
  movePlaylistItem,
  removePlaylistItems,
  replacePlaylistSongs,
  restoreGraveyardItem,
  selectPlaylistGraveyard,
  selectPlaylistMenuFacts,
  undoForgetGraveyardItems,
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
/** The playlist's entries in order, live and in the Graveyard: what every member must agree on. */
const entries = (db: TestDatabase, id = 1) => {
  const rows = db
    .select()
    .from(playlistItems)
    .where(eq(playlistItems.playlistId, id))
    .orderBy(playlistItems.orderKey, playlistItems.syncId)
    .all();
  return {
    live: rows.flatMap((row) => (row.deleted ? [] : [[row.syncId, row.addedAt]])),
    graveyard: rows.flatMap((row) =>
      row.deleted && row.removedAt !== null ? [[row.syncId, row.removedAt]] : [],
    ),
  };
};
const itemIds = (db: TestDatabase, id = 1): number[] =>
  db
    .select()
    .from(playlistItems)
    .where(eq(playlistItems.playlistId, id))
    .orderBy(playlistItems.orderKey, playlistItems.syncId)
    .all()
    .flatMap((row) => (row.deleted ? [] : [row.id]));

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

for (const all of [true, false])
  test(`Undo puts ${all ? "an emptied Graveyard" : "the one song"} back with its dates, for every member too`, () => {
    const [a, c] = itemIds(phone);
    removePlaylistItems(phone, drive, [a!], 410);
    removePlaylistItems(phone, drive, [c!], 420);
    send(phone, member, 430);
    const before = entries(phone);
    assert.deepEqual(entries(member), before);

    const forgotten = forgetGraveyardItems(phone, drive, all ? undefined : c!, 500);
    assert.equal(forgotten.entries.length, all ? 2 : 1);
    send(phone, member, 510);
    assert.equal(entries(member).graveyard.length, all ? 0 : 1);
    assert.equal(selectPlaylistMenuFacts(phone, drive).graveyard, !all);

    undoForgetGraveyardItems(phone, forgotten);
    assert.deepEqual(entries(phone), before);
    assert.equal(selectPlaylistGraveyard(phone, drive).length, 2);
    send(phone, member, 700);
    assert.deepEqual(entries(member), before);
    // Back in every sense: another member restores it to the playlist.
    restoreGraveyardItem(member, 1, forgottenOn(member, before.graveyard[0]![0]), 800);
    send(member, phone, 900);
    assert.equal(entries(phone).live.length, 2);
  });

test("a song another member restored between its forgetting and the Undo stays in the playlist", () => {
  const [a] = itemIds(phone);
  removePlaylistItems(phone, drive, [a!], 410);
  send(phone, member, 420);
  const syncId = entries(phone).graveyard[0]![0];
  const forgotten = forgetGraveyardItems(phone, drive, undefined, 500);
  // The member hasn't received the forgetting, nor this phone the restore.
  restoreGraveyardItem(member, 1, forgottenOn(member, syncId), 550);
  undoForgetGraveyardItems(phone, forgotten);
  const changes = [phone, member].map(
    (db) => selectUnpushedPlaylist(db, playlistSyncId, 100).rows.playlistEntries,
  );
  for (const [held, arriving] of [changes, changes.toReversed()])
    assert.deepEqual(
      mergeTableRows("playlistEntries", held!, arriving!).rows.map((row) => [row.id, row.deleted]),
      [[syncId, false]],
    );
});

/** The row [syncId] has on [db]. */
const forgottenOn = (db: TestDatabase, syncId: unknown): number =>
  db
    .select()
    .from(playlistItems)
    .where(eq(playlistItems.syncId, String(syncId)))
    .get()!.id;

test("a forgotten entry changed since stays forgotten, and forgetting nothing says so", () => {
  const [a] = itemIds(phone);
  assert.deepEqual(forgetGraveyardItems(phone, drive, undefined, 450).entries, []);
  assert.deepEqual(forgetGraveyardItems(phone, drive, a!, 450).entries, []);
  removePlaylistItems(phone, drive, [a!], 500);
  const forgotten = forgetGraveyardItems(phone, drive, undefined, 510);
  phone.update(playlistItems).set({ changedAt: 550 }).where(eq(playlistItems.id, a!)).run();
  undoForgetGraveyardItems(phone, forgotten);
  assert.deepEqual(entries(phone).graveyard, []);
});
