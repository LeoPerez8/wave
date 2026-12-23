/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { eq } from "drizzle-orm";

import { confirmHeldDeletes, deletePlaylists, undoPlaylistsDeletion } from "./playlistDeletion.ts";
import { setPlaylistImage, takeDeletedPlaylistImages } from "./playlistImages.ts";
import {
  addToPlaylist,
  createPlaylist,
  movePlaylistItem,
  removePlaylistItems,
  selectPlaylist,
  selectPlaylistGraveyard,
  selectPlaylists,
  undoPlaylistAdd,
} from "./playlists.ts";
import * as schema from "./schema.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";

const NOBODY: ReadonlySet<number> = new Set();
const IMAGE = { path: "/a.jpg", thumbPath: "/a_t.jpg", originalPath: "/a_o.jpg", framing: "{}" };

let db: TestDatabase;
/** Five songs added at two times, one moved, one in the Graveyard, one removed past it; an image. */
let drive: number;
let gym: number;

beforeEach(async () => {
  db = await openTestDatabase();
  const songs = ["Low Lamp", "Glass Tide", "Harbor Lights", "Slow Pier", "Far Bell"].map(
    (title) => ({ source: "library" as const, trackId: addTrack(db, { title }) }),
  );
  drive = createPlaylist(db, "Drive", songs.slice(0, 3), 100).playlistId;
  const later = addToPlaylist(db, drive, songs.slice(3), 200).itemIds;
  movePlaylistItem(db, drive, later[0]!, 0, 300);
  removePlaylistItems(db, drive, [selectPlaylist(db, drive)!.items[1]!.itemId], 400);
  undoPlaylistAdd(db, drive, [later[1]!], 500);
  setPlaylistImage(db, drive, IMAGE);
  gym = createPlaylist(db, "Gym", songs.slice(0, 1), 600).playlistId;
});

/** The playlist as the listener sees it: its row, its songs in order and its Graveyard. */
const seen = (id: number) => ({
  page: selectPlaylist(db, id),
  graveyard: selectPlaylistGraveyard(db, id),
  dates: db
    .select({ id: schema.playlistItems.id, addedAt: schema.playlistItems.addedAt })
    .from(schema.playlistItems)
    .where(eq(schema.playlistItems.playlistId, id))
    .all(),
});
const names = () => selectPlaylists(db).map((row) => row.name);
const makeCollaborative = (id: number): void => {
  const { syncId } = db
    .select({ syncId: schema.playlists.syncId })
    .from(schema.playlists)
    .where(eq(schema.playlists.id, id))
    .get()!;
  db.insert(schema.collaborations)
    .values({ playlistSyncId: syncId, owned: true, members: "[]" })
    .run();
};

for (const kind of ["own", "collaborative"] as const)
  test(`Undo brings the playlist back (${kind}) as it was, what was removed before staying removed`, () => {
    if (kind === "collaborative") makeCollaborative(drive);
    const before = seen(drive);
    assert.equal(before.page?.items.length, 3);
    assert.equal(before.graveyard.length, 1);

    const deletion = deletePlaylists(db, [drive], 1_000);
    assert.deepEqual(names(), ["Gym"]);
    assert.equal(selectPlaylist(db, drive), null);
    // Its image waits with it, whichever kind it is.
    assert.deepEqual(takeDeletedPlaylistImages(db, new Set([drive])), []);

    undoPlaylistsDeletion(db, deletion, 2_000);
    assert.deepEqual(seen(drive), before);
    assert.deepEqual(confirmHeldDeletes(db, NOBODY, 3_000), []);
    assert.deepEqual(takeDeletedPlaylistImages(db), []);
  });

test("one Undo brings back playlists of both kinds deleted together", () => {
  makeCollaborative(gym);
  const before = [seen(drive), seen(gym)];
  const deletion = deletePlaylists(db, [drive, gym], 1_000);
  assert.deepEqual(names(), []);
  undoPlaylistsDeletion(db, deletion, 2_000);
  assert.deepEqual([seen(drive), seen(gym)], before);
});

test("a held delete keeps its image until it's confirmed, once, and is past Undo then", () => {
  makeCollaborative(drive);
  const deletion = deletePlaylists(db, [drive], 1_000);
  assert.deepEqual(takeDeletedPlaylistImages(db), []);
  assert.deepEqual(confirmHeldDeletes(db, new Set([drive]), 2_000), []);
  assert.deepEqual(confirmHeldDeletes(db, NOBODY, 2_000), [drive]);
  assert.deepEqual(confirmHeldDeletes(db, NOBODY, 3_000), []);
  assert.deepEqual(takeDeletedPlaylistImages(db), ["/a.jpg", "/a_t.jpg", "/a_o.jpg"]);
  undoPlaylistsDeletion(db, deletion, 4_000);
  assert.deepEqual(names(), ["Gym"]);
});
