/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import * as schema from "./schema.ts";
import { shuffleAdders } from "./shuffleAdders.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";

let db: TestDatabase;

beforeEach(async () => {
  db = await openTestDatabase();
});

/** A playlist item of [playlistId] playing [trackId], added by [addedBy]; its id. */
const addItem = (
  playlistId: number,
  trackId: number,
  position: number,
  addedBy: string | null,
): number =>
  db
    .insert(schema.playlistItems)
    .values({ playlistId, trackId, orderKey: `a${position}`, addedAt: 0, changedAt: 0, addedBy })
    .returning()
    .get().id;

describe("Even Shuffle's adders", () => {
  test("read who added each playlist item, leaving out items with no recorded adder", () => {
    const song = addTrack(db, { title: "Dive", artist: "Sleep Token", album: "Eden" });
    const playlist = db
      .insert(schema.playlists)
      .values({ name: "Ours", createdAt: 0, updatedAt: 0, changedAt: 0 })
      .returning()
      .get().id;
    const ana = addItem(playlist, song, 0, "account-ana");
    const bia = addItem(playlist, song, 1, "account-bia");
    const old = addItem(playlist, song, 2, null);
    assert.deepEqual(
      shuffleAdders(db, [ana, bia, old, 999, ana]),
      new Map([
        [ana, "account-ana"],
        [bia, "account-bia"],
      ]),
    );
  });
});
