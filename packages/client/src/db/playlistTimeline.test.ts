/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";

import { privateCopyId, type YtAlbumSong } from "@wave/core";
import { eq, sql } from "drizzle-orm";

import { makePrivateCopy } from "./collaborations.ts";

import {
  addToPlaylist,
  createPlaylist,
  createPlaylistFromTimelineVersion,
  movePlaylistItem,
  recoverPlaylistTimelineSongs,
  removePlaylistItems,
  restorePlaylistItems,
  restoreRemovedPlaylistItem,
  selectPlaylistRemovals,
  selectPlaylists,
  selectPlaylistEntries,
  selectPlaylistTimelinePlaybackEntries,
} from "./playlists.ts";
import { closeTestDatabase, migrateTestDatabase, openTestDatabase } from "./testDatabase.ts";
import { playlists } from "./schema.ts";
import {
  keepPulledPlaylistTimelineRecord,
  markPlaylistTimelineActionPushed,
  keepPulledPlaylistTimelineHidden,
  selectPlaylistTimelineHidden,
  keepPlaylistTimelineCursor,
  selectPlaylistTimelineCursor,
  hidePlaylistTimelineAction,
  planPlaylistTimelineRecovery,
  selectHiddenPlaylistTimelineActions,
  selectPlaylistTimeline,
  selectCurrentPlaylistTimelineSongs,
  selectPlaylistTimelineRecords,
  selectPlaylistTimelineOpening,
  selectPlaylistTimelinePage,
  selectPlaylistTimelineVersion,
  selectPlaylistTimelineVersions,
  unhidePlaylistTimelineAction,
} from "./playlistTimeline.ts";

const song = (id: string): YtAlbumSong => ({
  videoId: id,
  title: `Song ${id}`,
  artists: ["Artist"],
  album: "Record",
  albumId: null,
  durationMs: 180_000,
  artworkUrl: null,
  explicit: false,
});

test("upgrade keeps legacy removals as incomplete records and makes no historical versions", async () => {
  const db = await openTestDatabase({ through: "0114_genre_changes" });
  try {
    db.run(sql`INSERT INTO playlists (id, sync_id, name, created_at, updated_at, changed_at, phone_id)
      VALUES (1, 'old-playlist', 'Old', 100, 100, 100, 'old-phone')`);
    db.run(sql`INSERT INTO playlist_items (sync_id, playlist_id, yt_song, order_key, added_at, changed_at, phone_id, deleted, removed_at)
      VALUES ('old-entry', 1, '{"videoId":"v-old","title":"Old song","artists":["Artist"],"album":"Album","durationMs":1000,"artworkUrl":null,"explicit":false}', 'a', 150, 200, 'old-phone', 1, 200)`);
    await migrateTestDatabase(db);
    const records = selectPlaylistTimelineRecords(db, 1);
    assert.deepEqual(
      records.map(({ kind, complete }) => [kind, complete]),
      [
        ["baseline", true],
        ["legacy", false],
      ],
    );
    assert.deepEqual(
      selectPlaylistTimelineVersions(db, 1).map(({ kind, songs }) => [kind, songs.length]),
      [["baseline", 0]],
    );
    hidePlaylistTimelineAction(db, "old-playlist", "legacy:old-entry", "viewer", 300);
    assert.deepEqual(selectHiddenPlaylistTimelineActions(db, "old-playlist", "viewer"), [
      "legacy:old-entry",
    ]);
    assert.deepEqual(
      selectPlaylistTimelineVersions(db, 1).map(({ actionId }) => actionId),
      ["baseline:old-playlist"],
    );
    const [removed] = selectPlaylistRemovals(db, 1);
    assert.ok(removed);
    restoreRemovedPlaylistItem(db, 1, removed.itemId, 400);
    assert.deepEqual(selectPlaylistRemovals(db, 1), []);
    const opening = selectPlaylistTimelineOpening(db, 1);
    const legacy = opening.find((row) => row.kind === "legacy");
    assert.equal(legacy?.complete, false);
    assert.deepEqual(
      legacy?.before.map(({ title, artists }) => [title, artists]),
      [["Old song", ["Artist"]]],
    );
    assert.deepEqual(legacy?.after, []);
    const marker = selectPlaylistTimelinePage(db, 1, 0, 10).find((row) => row.kind === "legacy");
    assert.deepEqual(
      marker?.songs.map(({ title, artists }) => [title, artists]),
      [["Old song", ["Artist"]]],
    );
    assert.equal(selectPlaylistTimelineVersion(db, 1, "legacy:old-entry", "before"), undefined);
    makePrivateCopy(db, "old-playlist");
    const legacyId = "legacy:" + privateCopyId("old-entry");
    const copied = selectPlaylistTimelineRecords(db, 1, true).find(({ id }) => id === legacyId);
    assert.ok(copied);
    assert.equal(copied.before[0]?.id, privateCopyId("old-entry"));
    const other = await openTestDatabase();
    try {
      const playlist = createPlaylist(other, "Other", [], 500);
      const target = other
        .select()
        .from(playlists)
        .where(eq(playlists.id, playlist.playlistId))
        .get();
      assert.ok(target);
      assert.ok(keepPulledPlaylistTimelineRecord(other, target.syncId, copied));
      assert.equal(
        selectPlaylistTimelinePage(other, playlist.playlistId, 0, 10)[0]?.songs[0]?.title,
        "Old song",
      );
      assert.deepEqual(selectPlaylistRemovals(other, playlist.playlistId), []);
    } finally {
      closeTestDatabase(other);
    }
    assert.deepEqual(
      selectHiddenPlaylistTimelineActions(db, privateCopyId("old-playlist"), "viewer"),
      [legacyId],
    );
    assert.equal(
      selectPlaylistTimelineRecords(db, 1, true).find(({ kind }) => kind === "legacy")?.id,
      legacyId,
    );
  } finally {
    closeTestDatabase(db);
  }
});

test("current playlist identities follow its live entries", async () => {
  const db = await openTestDatabase();
  try {
    const created = createPlaylist(
      db,
      "Live",
      [
        { source: "stream", song: song("live-a") },
        { source: "stream", song: song("live-b") },
      ],
      100,
    );
    const first = selectCurrentPlaylistTimelineSongs(db, created.playlistId);
    assert.deepEqual(
      first.map(({ title }) => title),
      ["Song live-a", "Song live-b"],
    );
    const removed = selectPlaylistEntries(db, created.playlistId)[0]!;
    removePlaylistItems(db, created.playlistId, [removed.itemId], 200);
    const current = selectCurrentPlaylistTimelineSongs(db, created.playlistId);
    assert.deepEqual(
      current.map(({ title }) => title),
      ["Song live-b"],
    );
    assert.notDeepEqual(
      current.map(({ id }) => id),
      first.map(({ id }) => id),
    );
  } finally {
    closeTestDatabase(db);
  }
});

test("undoing a manual removal is recorded as one recovery action", async () => {
  const db = await openTestDatabase();
  try {
    const created = createPlaylist(db, "Undo", [{ source: "stream", song: song("undo") }], 10);
    const entry = selectPlaylistEntries(db, created.playlistId)[0]!;
    const removal = removePlaylistItems(db, created.playlistId, [entry.itemId], 20);
    restorePlaylistItems(db, removal, 30);
    assert.deepEqual(
      selectPlaylistTimeline(db, created.playlistId).map(({ kind }) => kind),
      ["remove", "recover"],
    );
  } finally {
    closeTestDatabase(db);
  }
});

test("manual batches save complete ordered actions and reversible viewer-only hiding", async () => {
  const db = await openTestDatabase();
  try {
    const created = createPlaylist(
      db,
      "Timeline",
      [
        { source: "stream", song: song("a") },
        { source: "stream", song: song("b") },
      ],
      100,
    );
    const [a, b] = selectPlaylistEntries(db, created.playlistId);
    addToPlaylist(
      db,
      created.playlistId,
      [
        { source: "stream", song: song("c") },
        { source: "stream", song: song("d") },
      ],
      200,
    );
    movePlaylistItem(db, created.playlistId, b!.itemId, 0, 300);
    const d = selectPlaylistEntries(db, created.playlistId).find(
      (entry) => entry.source !== "library" && entry.song.title === "Song d",
    )!;
    removePlaylistItems(db, created.playlistId, [a!.itemId, d.itemId], 400);

    const actions = selectPlaylistTimeline(db, created.playlistId);
    assert.deepEqual(
      actions.map(({ kind }) => kind),
      ["add", "move", "remove"],
    );
    assert.deepEqual(
      actions[0]!.before.map(({ title }) => title),
      ["Song a", "Song b"],
    );
    assert.deepEqual(
      actions[0]!.after.map(({ title }) => title),
      ["Song a", "Song b", "Song c", "Song d"],
    );
    const actionId = actions[1]!.id;
    const playlistSyncId = db
      .select({ syncId: playlists.syncId })
      .from(playlists)
      .where(eq(playlists.id, created.playlistId))
      .get()!.syncId;
    hidePlaylistTimelineAction(db, playlistSyncId, actionId, "viewer-a", 500);
    assert.deepEqual(selectHiddenPlaylistTimelineActions(db, playlistSyncId, "viewer-a"), [
      actionId,
    ]);
    assert.deepEqual(selectHiddenPlaylistTimelineActions(db, playlistSyncId, "viewer-b"), []);
    unhidePlaylistTimelineAction(db, playlistSyncId, actionId, "viewer-a");
    assert.deepEqual(selectHiddenPlaylistTimelineActions(db, playlistSyncId, "viewer-a"), []);

    const removed = actions[2]!;
    const before = selectPlaylistTimelineVersions(db, created.playlistId).find(
      (version) => version.actionId === removed.id && version.side === "before",
    )!;
    assert.deepEqual(
      selectPlaylistTimelinePlaybackEntries(db, created.playlistId, before.songs).map((entry) =>
        entry.source === "library" ? entry.track.title : entry.song.title,
      ),
      ["Song b", "Song a", "Song c", "Song d"],
    );
    const copy = createPlaylistFromTimelineVersion(
      db,
      created.playlistId,
      before.actionId,
      before.side,
      "Snapshot",
      450,
    );
    assert.deepEqual(
      selectPlaylistEntries(db, copy.playlistId).map((entry) =>
        entry.source === "library" ? entry.track.title : entry.song.title,
      ),
      ["Song b", "Song a", "Song c", "Song d"],
    );
    addToPlaylist(db, copy.playlistId, [{ source: "stream", song: song("d") }], 475);
    assert.deepEqual(
      selectPlaylistEntries(db, created.playlistId).map((entry) =>
        entry.source === "library" ? entry.track.title : entry.song.title,
      ),
      ["Song b", "Song c"],
    );
    const missing = before.songs.find((song) => !removed.after.some(({ id }) => id === song.id))!;
    assert.equal(
      recoverPlaylistTimelineSongs(
        db,
        created.playlistId,
        before.actionId,
        before.side,
        [missing.id],
        removed.after.map(({ id }) => id),
        500,
      ),
      true,
    );
    assert.deepEqual(
      selectPlaylistEntries(db, created.playlistId).map((entry) =>
        entry.source === "library" ? entry.track.title : entry.song.title,
      ),
      ["Song b", "Song a", "Song c"],
    );
    const afterRecovery = selectPlaylistEntries(db, created.playlistId).map((entry) =>
      entry.source === "library" ? entry.track.title : entry.song.title,
    );
    assert.equal(
      recoverPlaylistTimelineSongs(
        db,
        created.playlistId,
        before.actionId,
        before.side,
        [before.songs[3]!.id],
        removed.after.map(({ id }) => id),
        600,
      ),
      false,
    );
    assert.deepEqual(
      selectPlaylistEntries(db, created.playlistId).map((entry) =>
        entry.source === "library" ? entry.track.title : entry.song.title,
      ),
      afterRecovery,
    );
  } finally {
    closeTestDatabase(db);
  }
});

test("pages split simultaneous actions without loading other versions", async () => {
  const db = await openTestDatabase();
  try {
    const { playlistId } = createPlaylist(
      db,
      "Pages",
      ["a", "b", "c"].map((id) => ({ source: "stream" as const, song: song(id) })),
      100,
    );
    for (const entry of selectPlaylistEntries(db, playlistId))
      removePlaylistItems(db, playlistId, [entry.itemId], 200);
    const first = selectPlaylistTimelinePage(db, playlistId, 0, 2);
    const next = selectPlaylistTimelinePage(db, playlistId, 2, 2);
    assert.equal(first.length, 2);
    assert.equal(next.length, 1);
    assert.deepEqual(
      [...first, ...next].map((row) => row.songs[0]?.title),
      ["Song c", "Song b", "Song a"],
    );
    const id = next[0]!.id;
    assert.equal(selectPlaylistTimelineVersion(db, playlistId + 1, id, "before"), undefined);
    db.run(
      sql`UPDATE playlist_timeline_items SET song_json='broken' WHERE action_id=${id} AND side='after'`,
    );
    assert.equal(selectPlaylistTimelinePage(db, playlistId, 0, 2).length, 2);
    assert.equal(selectPlaylistTimelinePage(db, playlistId, 2, 2)[0]?.songs[0]?.title, "Song a");
    assert.equal(selectPlaylistTimelineVersion(db, playlistId, id, "before")?.songs.length, 3);
  } finally {
    closeTestDatabase(db);
  }
});

test("paged append changes decode stored stream entries on every page", async () => {
  const db = await openTestDatabase();
  try {
    const { playlistId } = createPlaylist(db, "Append", [], 1);
    for (const key of ["first", "last"])
      addToPlaylist(db, playlistId, [{ source: "stream", song: song(key) }], 2);
    for (const [offset, key] of ["last", "first"].entries()) {
      const row = selectPlaylistTimelinePage(db, playlistId, offset, 1)[0]!;
      assert.equal(row.songs[0]?.title, `Song ${key}`);
      assert.equal(row.songs[0]?.songKey, `yt:${key}`);
      assert.deepEqual(row.songs[0]?.artists, ["Artist"]);
      assert.deepEqual(
        selectPlaylistTimelineVersion(db, playlistId, row.id, "after")?.songs.at(-1),
        row.songs[0],
      );
    }
  } finally {
    closeTestDatabase(db);
  }
});

test("recovery refuses a recording re-added under a different entry id", async () => {
  const db = await openTestDatabase();
  try {
    const songs = [{ source: "stream" as const, song: song("again") }];
    const { playlistId, itemIds } = createPlaylist(db, "Again", songs, 1);
    removePlaylistItems(db, playlistId, itemIds, 2);
    addToPlaylist(db, playlistId, songs, 3);
    const current = selectCurrentPlaylistTimelineSongs(db, playlistId);
    const baseline = selectPlaylistTimelineVersions(db, playlistId)[0]!;
    const selected = [baseline.songs[0]!.id];
    assert.notEqual(selected[0], current[0]!.id);
    assert.equal(planPlaylistTimelineRecovery(current, baseline, selected, [current[0]!.id]), null);
  } finally {
    closeTestDatabase(db);
  }
});

test("upgrade snapshots match live recording identities and tolerate unreadable entries", async () => {
  const db = await openTestDatabase({ through: "0114_genre_changes" });
  try {
    const { playlistId } = createPlaylist(db, "Old", [{ source: "stream", song: song("old") }], 1);
    db.run(sql`INSERT INTO playlist_items (sync_id, playlist_id, yt_song, order_key, added_at, changed_at, phone_id)
      VALUES ('broken', ${playlistId}, '{', 'z', 2, 2, 'old')`);
    await migrateTestDatabase(db);
    const versions = selectPlaylistTimelineVersions(db, playlistId);
    assert.equal(versions.length, 1);
    assert.deepEqual(versions[0]!.songs, selectCurrentPlaylistTimelineSongs(db, playlistId));
    assert.equal(versions[0]!.songs[0]!.songKey, "yt:old");
  } finally {
    closeTestDatabase(db);
  }
});

test("a private copy can play, save and recover the original order before a removal", async () => {
  const db = await openTestDatabase();
  try {
    const { playlistId } = createPlaylist(
      db,
      "Shared",
      ["a", "b", "c"].map((id) => ({ source: "stream" as const, song: song(id) })),
      100,
    );
    const syncId = selectPlaylists(db)[0]!.syncId!;
    removePlaylistItems(db, playlistId, [selectPlaylistEntries(db, playlistId)[1]!.itemId], 200);
    makePrivateCopy(db, syncId);
    const [baseline, removal] = selectPlaylistTimelineRecords(db, playlistId);
    const current = selectCurrentPlaylistTimelineSongs(db, playlistId);
    const ids = current.map(({ id }) => id);
    assert.deepEqual(
      removal!.after.map(({ id }) => id),
      ids,
    );
    assert.deepEqual(
      baseline!.after.map(({ id }) => id),
      removal!.before.map(({ id }) => id),
    );
    const titles = (entries: ReturnType<typeof selectPlaylistEntries>) =>
      entries.map((entry) => (entry.source === "library" ? entry.track.title : entry.song.title));
    const expected = ["Song a", "Song b", "Song c"];
    assert.deepEqual(
      titles(selectPlaylistTimelinePlaybackEntries(db, playlistId, removal!.before)),
      expected,
    );
    const saved = createPlaylistFromTimelineVersion(
      db,
      playlistId,
      removal!.id,
      "before",
      "Saved",
      300,
    );
    assert.deepEqual(titles(selectPlaylistEntries(db, saved.playlistId)), expected);
    assert.equal(
      recoverPlaylistTimelineSongs(
        db,
        playlistId,
        removal!.id,
        "before",
        [removal!.before[1]!.id],
        ids,
        400,
      ),
      true,
    );
    assert.deepEqual(titles(selectPlaylistEntries(db, playlistId)), expected);
  } finally {
    closeTestDatabase(db);
  }
});

test("copied history syncs independently and the original actions can return on rejoin", async () => {
  const db = await openTestDatabase();
  try {
    const { playlistId } = createPlaylist(db, "Shared", [], 100);
    const syncId = selectPlaylists(db)[0]!.syncId!;
    const copyId = privateCopyId(syncId);
    addToPlaylist(db, playlistId, [{ source: "stream", song: song("a") }], 200);
    const original = selectPlaylistTimelineRecords(db, playlistId);
    for (const action of original) markPlaylistTimelineActionPushed(db, action.id, "editor");
    const hidden = { actionId: original[1]!.id, hidden: true, changedAt: 300, phoneId: "phone" };
    keepPulledPlaylistTimelineHidden(db, syncId, "viewer", hidden);
    keepPlaylistTimelineCursor(db, copyId, "12");
    makePrivateCopy(db, syncId);
    const pending = selectPlaylistTimelineRecords(db, playlistId, true);
    assert.deepEqual(
      pending.map(({ kind }) => kind),
      ["baseline", "add"],
    );
    assert.equal(selectPlaylistTimelineCursor(db, copyId), "0");
    assert.deepEqual(selectPlaylistTimelineHidden(db, syncId, "viewer"), []);
    const copied = pending[1]!;
    assert.deepEqual(selectPlaylistTimelineHidden(db, copyId, "viewer"), [
      { ...hidden, actionId: copied.id, pushed: false },
    ]);
    assert.deepEqual(selectPlaylistTimelineHidden(db, copyId, "other"), []);
    // An acknowledgement identifies the uploader, who need not have made the original edit.
    markPlaylistTimelineActionPushed(db, copied.id, "viewer");
    assert.equal(selectPlaylistTimeline(db, playlistId)[0]!.authorId, null);
    const shared = {
      syncId,
      name: "Rejoined",
      createdAt: 100,
      updatedAt: 200,
      changedAt: 200,
      phoneId: "phone",
    };
    const other = await openTestDatabase();
    try {
      const second = other.insert(playlists).values(shared).returning().get();
      for (const action of original)
        assert.ok(keepPulledPlaylistTimelineRecord(other, syncId, action));
      makePrivateCopy(other, syncId);
      assert.deepEqual(selectPlaylistTimelineRecords(other, second.id, true), pending);
    } finally {
      closeTestDatabase(other);
    }
    const rejoined = db.insert(playlists).values(shared).returning().get();
    for (const action of original) assert.ok(keepPulledPlaylistTimelineRecord(db, syncId, action));
    assert.equal(selectPlaylistTimeline(db, rejoined.id)[0]!.id, original[1]!.id);
  } finally {
    closeTestDatabase(db);
  }
});
