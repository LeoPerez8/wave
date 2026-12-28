/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";

import { privateCopyId, readPullPage, type PlaylistSong } from "@wave/core";

import {
  applyMembership,
  selectCollaborations,
  selectPrivateCopyNotices,
} from "./collaborations.ts";
import {
  addToPlaylist,
  createPlaylist,
  renamePlaylist,
  selectPlaylists,
  removePlaylistItems,
  selectPlaylistEntries,
} from "./playlists.ts";
import {
  keepPulledPlaylistTimelineHidden,
  keepPulledPlaylistTimelineRecord,
  keepPlaylistTimelineCursor,
  selectPlaylistTimelineCursor,
  markPlaylistTimelineActionPushed,
  selectCurrentPlaylistTimelineSongs,
  selectPlaylistTimelineHidden,
  selectPlaylistTimelineRecords,
} from "./playlistTimeline.ts";
import { applyPlaylistPage, selectUnpushedPlaylist } from "./syncRows.ts";
import { closeTestDatabase, openTestDatabase } from "./testDatabase.ts";

const song = (title: string): PlaylistSong => ({
  source: "unsearched",
  song: { title, artists: ["Artist"], album: null, durationMs: 200_000, artworkUrl: null },
});

test("removal after rejoining merges shared and offline edits into the member's edited copy", async (t) => {
  const owner = await openTestDatabase();
  const db = await openTestDatabase();
  t.after(() => {
    closeTestDatabase(owner);
    closeTestDatabase(db);
  });
  const { playlistId } = createPlaylist(owner, "Shared", [song("First")], 100);
  const syncId = selectPlaylists(owner)[0]!.syncId!;
  const copyId = privateCopyId(syncId);
  const join = (now: number, phone = db) => {
    applyMembership(phone, { collaborations: [{ playlistId: syncId, members: [] }], ended: [] });
    const { rows } = selectUnpushedPlaylist(owner, syncId, 100);
    const page = readPullPage(JSON.stringify({ ...rows, cursor: String(now), more: false }));
    assert.ok(page);
    applyPlaylistPage(phone, syncId, page, now);
    for (const action of selectPlaylistTimelineRecords(owner, playlistId))
      assert.ok(keepPulledPlaylistTimelineRecord(phone, syncId, action));
    return selectCollaborations(phone)[0]!.playlistId!;
  };
  const remove = () => assert.ok(applyMembership(db, { collaborations: [], ended: [] }));
  const copy = join(150);
  remove();
  const first = selectPlaylistTimelineRecords(db, copy)[0]!;
  markPlaylistTimelineActionPushed(db, first.id, "me");
  renamePlaylist(db, copy, "Mine", 200);
  addToPlaylist(db, copy, [song("Personal")], 250);
  const personal = selectPlaylistTimelineRecords(db, copy);
  keepPlaylistTimelineCursor(db, copyId, "12");
  const visibility = { actionId: first.id, hidden: false, changedAt: 250, phoneId: "phone" };
  keepPulledPlaylistTimelineHidden(db, copyId, "me", visibility);

  addToPlaylist(owner, playlistId, [song("Shared again")], 300);
  const rejoined = join(350);
  const other = await openTestDatabase();
  t.after(() => closeTestDatabase(other));
  const otherCopy = join(350, other);
  applyMembership(other, { collaborations: [], ended: [] });
  assert.equal(selectPlaylists(other)[0]!.syncId, copyId);
  addToPlaylist(db, rejoined, [song("Offline")], 400);
  removePlaylistItems(db, rejoined, [selectPlaylistEntries(db, rejoined)[0]!.itemId], 450);
  const shared = selectPlaylistTimelineRecords(db, rejoined);
  for (const action of shared)
    keepPulledPlaylistTimelineHidden(db, syncId, "me", {
      ...visibility,
      actionId: action.id,
      hidden: true,
      changedAt: 200,
    });
  remove();

  assert.deepEqual(selectCollaborations(db), []);
  assert.equal(selectPlaylistTimelineCursor(db, copyId), "12");
  assert.deepEqual(selectPrivateCopyNotices(db), [copy]);
  assert.deepEqual(
    selectPlaylists(db).map(({ syncId, name }) => [syncId, name]),
    [[copyId, "Mine"]],
  );
  const current = selectCurrentPlaylistTimelineSongs(db, copy);
  assert.deepEqual(current.map(({ title }) => title).sort(), [
    "Offline",
    "Personal",
    "Shared again",
  ]);
  const history = selectPlaylistTimelineRecords(db, copy);
  assert.deepEqual(history.slice(0, personal.length), personal);
  assert.equal(history.length, personal.length + 3);
  const otherHistory = selectPlaylistTimelineRecords(other, otherCopy);
  assert.deepEqual(history[2], otherHistory[1]);
  const hidden = selectPlaylistTimelineHidden(db, copyId, "me");
  assert.deepEqual(
    hidden.find(({ actionId }) => actionId === first.id),
    { ...visibility, pushed: true },
  );
  assert.deepEqual(selectPlaylistTimelineHidden(db, syncId, "me"), []);
  for (const action of shared.slice(1)) {
    const id = "private:" + privateCopyId(action.id);
    const copied = history.find((row) => row.id === id)!;
    assert.equal(copied.pushed, false);
    assert.ok(hidden.some((row) => row.actionId === id && row.hidden && !row.pushed));
    for (const side of ["before", "after"] as const) {
      assert.deepEqual(
        copied[side].map((item) => item.id),
        action[side].map((item) => privateCopyId(item.id)),
      );
      for (const item of copied[side])
        assert.equal(
          [...current, ...first.after].find((entry) => entry.title === item.title)?.id,
          item.id,
        );
    }
  }
});
