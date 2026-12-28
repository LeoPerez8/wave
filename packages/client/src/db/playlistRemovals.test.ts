import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY_SYNC_TABLES, readPullPage } from "@wave/core";
import {
  createPlaylist,
  appendPlaylistSongs,
  replacePlaylistSongs,
  removePlaylistItems,
  restoreRemovedPlaylistItem,
  selectPlaylistEntries,
  selectPlaylistRemovals,
  selectPlaylistMenuFacts,
  selectPlaylistsMenuFacts,
  settleUnsearchedEntries,
  addToPlaylist,
  undoPlaylistAdd,
} from "./playlists.ts";
import { applyPulledPage, selectUnpushed } from "./syncRows.ts";
import * as schema from "./schema.ts";
import { addTrack, openTestDatabase, traceQueries } from "./testDatabase.ts";

test("a new phone receives removed songs and later receives their Timeline restore", async () => {
  const phone = await openTestDatabase();
  const other = await openTestDatabase();
  const { playlistId } = createPlaylist(
    phone,
    "Drive",
    [
      {
        source: "unavailable",
        song: {
          title: "Lost",
          artists: ["Radiohead"],
          album: null,
          durationMs: null,
          artworkUrl: null,
          reason: "notFound",
        },
      },
    ],
    100,
  );
  const entry = selectPlaylistEntries(phone, playlistId)[0]!;
  removePlaylistItems(phone, playlistId, [entry.itemId], 200);
  const send = (now: number) => {
    const changes = selectUnpushed(phone, 100, () => null).rows;
    const page = readPullPage(
      JSON.stringify({ ...EMPTY_SYNC_TABLES, ...changes, cursor: String(now), more: false }),
    );
    assert.ok(page);
    applyPulledPage(other, page, new Map(), now);
  };
  send(300);
  assert.equal(selectPlaylistEntries(other, 1).length, 0);
  assert.deepEqual(
    selectPlaylistRemovals(other, 1).map((e) => [e.source, e.removedAt]),
    [["unavailable", 200]],
  );
  restoreRemovedPlaylistItem(phone, playlistId, entry.itemId, 400);
  send(500);
  assert.deepEqual(selectPlaylistRemovals(other, 1), []);
  assert.equal(selectPlaylistEntries(other, 1).length, 1);
});

const listed = (title: string) => ({
  source: "unavailable" as const,
  song: {
    title,
    artists: ["Radiohead"],
    album: null,
    durationMs: null,
    artworkUrl: null,
    reason: "notFound" as const,
  },
});

test("Restore brings a removed song back between its surviving neighbours", async () => {
  const db = await openTestDatabase();
  const { playlistId } = createPlaylist(db, "Drive", [listed("A"), listed("B"), listed("C")], 100);
  const itemId = selectPlaylistEntries(db, playlistId)[1]!.itemId;
  removePlaylistItems(db, playlistId, [itemId], 200);
  restoreRemovedPlaylistItem(db, playlistId, itemId, 300);
  assert.deepEqual(
    selectPlaylistEntries(db, playlistId).map((e) => e.source === "unavailable" && e.song.title),
    ["A", "B", "C"],
  );
  assert.deepEqual(selectPlaylistRemovals(db, playlistId), []);
});

test("Restore appends when the old playlist positions have gone", async () => {
  const db = await openTestDatabase();
  const { playlistId } = createPlaylist(db, "Drive", [listed("A"), listed("B"), listed("C")], 100);
  const itemId = selectPlaylistEntries(db, playlistId)[1]!.itemId;
  removePlaylistItems(db, playlistId, [itemId], 200);
  replacePlaylistSongs(db, playlistId, [listed("D"), listed("E"), listed("F"), listed("G")], 300);
  restoreRemovedPlaylistItem(db, playlistId, itemId, 400);
  assert.deepEqual(
    selectPlaylistEntries(db, playlistId).map((e) => e.source === "unavailable" && e.song.title),
    ["D", "E", "F", "G", "B"],
  );
});

const unsearched = (title: string) => ({
  source: "unsearched" as const,
  song: { title, artists: ["Radiohead"], album: null, durationMs: 200_000, artworkUrl: null },
});

test("Restore keeps the old place when a neighbour changed since but is still beside it", async () => {
  const db = await openTestDatabase();
  const { playlistId } = createPlaylist(
    db,
    "Drive",
    [unsearched("A"), listed("B"), unsearched("C")],
    100,
  );
  const b = selectPlaylistEntries(db, playlistId)[1]!;
  removePlaylistItems(db, playlistId, [b.itemId], 200);
  // The background fill resolving both neighbours stamps them after the removal.
  settleUnsearchedEntries(db, unsearched("A").song, listed("A"), 300);
  settleUnsearchedEntries(db, unsearched("C").song, listed("C"), 300);
  restoreRemovedPlaylistItem(db, playlistId, b.itemId, 400);
  assert.deepEqual(
    selectPlaylistEntries(db, playlistId).map((e) => e.source === "unavailable" && e.song.title),
    ["A", "B", "C"],
  );
});

test("Restore keeps the old place when only one old neighbour remains", async () => {
  const db = await openTestDatabase();
  const { playlistId } = createPlaylist(
    db,
    "Drive",
    [listed("A"), listed("B"), listed("C"), listed("D")],
    100,
  );
  const [a, b] = selectPlaylistEntries(db, playlistId);
  removePlaylistItems(db, playlistId, [a!.itemId, b!.itemId], 200);
  restoreRemovedPlaylistItem(db, playlistId, b!.itemId, 300);
  assert.deepEqual(
    selectPlaylistEntries(db, playlistId).map((e) => e.source === "unavailable" && e.song.title),
    ["B", "C", "D"],
  );
});

test("a re-added song with an unfilled match title is not offered for recovery", async () => {
  const db = await openTestDatabase();
  const { playlistId } = createPlaylist(db, "Drive", [listed("A")], 100);
  const original = selectPlaylistEntries(db, playlistId)[0]!;
  removePlaylistItems(db, playlistId, [original.itemId], 200);
  appendPlaylistSongs(db, playlistId, [listed("A")], 300);
  db.update(schema.playlistItems).set({ matchTitle: null }).run();

  assert.deepEqual(selectPlaylistRemovals(db, playlistId), []);

  const trackId = addTrack(db, { title: "B", artist: "Radiohead" });
  const { playlistId: libraryPlaylistId } = createPlaylist(
    db,
    "Library",
    [{ source: "library", trackId }],
    100,
  );
  const libraryEntry = selectPlaylistEntries(db, libraryPlaylistId)[0]!;
  removePlaylistItems(db, libraryPlaylistId, [libraryEntry.itemId], 200);
  appendPlaylistSongs(db, libraryPlaylistId, [{ source: "library", trackId }], 300);
  db.update(schema.tracks).set({ matchTitle: null }).run();

  assert.deepEqual(selectPlaylistRemovals(db, libraryPlaylistId), []);
});

test("a playlist's menu reads whether it has anything to download in one go (#1644)", async () => {
  const db = await openTestDatabase();
  const trackId = addTrack(db, { title: "Airbag", artist: "Radiohead" });
  const library = createPlaylist(db, "Mine", [{ source: "library", trackId }], 100).playlistId;
  assert.deepEqual(selectPlaylistMenuFacts(db, library), {
    downloadable: false,
    allDownloaded: false,
  });
  // An unavailable entry has nothing to download.
  const lost = createPlaylist(db, "Lost", [listed("A")], 100).playlistId;
  assert.deepEqual(selectPlaylistMenuFacts(db, lost), {
    downloadable: false,
    allDownloaded: false,
  });
  const imported = createPlaylist(
    db,
    "Imported",
    [{ source: "library", trackId }, unsearched("Lucky")],
    100,
  ).playlistId;
  assert.deepEqual(selectPlaylistMenuFacts(db, imported), {
    downloadable: true,
    allDownloaded: false,
  });
  // Removed by hand, the unsearched entry leaves a removal and nothing to download.
  const removed = selectPlaylistEntries(db, imported)[1]!.itemId;
  removePlaylistItems(db, imported, [removed], 200);
  assert.deepEqual(selectPlaylistMenuFacts(db, imported), {
    downloadable: false,
    allDownloaded: false,
  });
});

test("every playlist's menu facts are read at once, naming only playlists with one (#2252)", async () => {
  const db = await openTestDatabase();
  const trackId = addTrack(db, { title: "Airbag", artist: "Radiohead" });
  const library = createPlaylist(db, "Mine", [{ source: "library", trackId }], 100).playlistId;
  const lost = createPlaylist(db, "Lost", [listed("A")], 100).playlistId;
  const imported = createPlaylist(
    db,
    "Imported",
    [{ source: "library", trackId }, unsearched("Lucky")],
    100,
  ).playlistId;
  const trimmed = createPlaylist(
    db,
    "Trimmed",
    [unsearched("One"), unsearched("Two")],
    100,
  ).playlistId;
  removePlaylistItems(db, trimmed, [selectPlaylistEntries(db, trimmed)[0]!.itemId], 200);
  const facts = selectPlaylistsMenuFacts(db);
  assert.equal(facts.has(library), false);
  assert.equal(facts.has(lost), false);
  assert.deepEqual(facts.get(imported), {
    downloadable: true,
    allDownloaded: false,
  });
  assert.deepEqual(facts.get(trimmed), selectPlaylistMenuFacts(db, trimmed));
  assert.deepEqual(facts.get(trimmed), {
    downloadable: true,
    allDownloaded: false,
  });
});

test("Undo of an add takes out the entries it made without recording removals", async () => {
  const db = await openTestDatabase();
  const { playlistId } = createPlaylist(db, "Drive", [listed("A"), listed("B")], 100);
  const ids = () => selectPlaylistEntries(db, playlistId).map((entry) => entry.itemId);
  const before = ids();
  const added = addToPlaylist(db, playlistId, [listed("B"), listed("C"), listed("D")], 200);
  assert.deepEqual([added.added, added.alreadyIn], [2, 1]);
  assert.deepEqual(ids(), [...before, ...added.itemIds]);
  const later = addToPlaylist(db, playlistId, [listed("E")], 300);
  // One the owner removed by hand meanwhile stays in Removed.
  removePlaylistItems(db, playlistId, [added.itemIds[1]!], 400);

  undoPlaylistAdd(db, playlistId, added.itemIds, 500);

  assert.deepEqual(ids(), [...before, ...later.itemIds]);
  assert.deepEqual(
    selectPlaylistRemovals(db, playlistId).map((entry) => entry.itemId),
    [added.itemIds[1]],
  );
});

test("Undo of a large add takes one statement's worth of bound values", async () => {
  const db = await openTestDatabase();
  const { playlistId } = createPlaylist(db, "Large", [], 100);
  const songs = Array.from({ length: 1_100 }, (_, index) => listed(`Song ${index}`));
  const { itemIds } = addToPlaylist(db, playlistId, songs, 200);
  assert.equal(new Set(itemIds).size, songs.length);
  const { queries } = traceQueries(db, () => undoPlaylistAdd(db, playlistId, itemIds, 300));
  assert.ok(queries.every((query) => (query.sql.match(/\?/g) ?? []).length < 20));
  assert.deepEqual(selectPlaylistEntries(db, playlistId), []);
  assert.deepEqual(selectPlaylistRemovals(db, playlistId), []);
});
