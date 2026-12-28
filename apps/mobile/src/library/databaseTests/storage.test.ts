import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import { normalizeTrack } from "@wave/core";
import { createPlaylist } from "@wave/client/db/playlists";
import {
  addMissingSong,
  addTrack,
  closeTestDatabase,
  openTestDatabase,
} from "@wave/client/testing";
import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";
import { runTestSync } from "../../lib/steppedTesting.ts";

test("Storage counts each file once through download, rescan and deletion", async () => {
  const db = await openTestDatabase();
  try {
    addMissingSong(db, { title: "Away" });
    const copy = addTrack(db, { title: "Copied" });
    const entry = { source: "library" as const, trackId: copy };
    createPlaylist(db, "First", [entry], 0);
    createPlaylist(db, "Second", [entry], 0);
    const store = await loadLibraryStore(
      fileURLToPath(new URL("../../../../../", import.meta.url)),
      db,
      { offThreadReads: true },
    );
    const read = () => Effect.runPromise(store.localStorageUsage);
    assert.deepEqual(await read(), { count: 1, bytes: 1000 });
    const download = {
      ...normalizeTrack({
        path: "/Wave/Song.m4a",
        title: "Song",
        artist: "Artist",
        album: "Album",
        durationMs: 180000,
      }),
      sizeBytes: 2000,
      modifiedAt: 1,
      sampleRate: null,
      bitrateKbps: null,
      artworkHash: null,
      hasLyrics: false,
      explicit: "unknown" as const,
      videoId: "video",
    };
    const saved = runTestSync(store.saveBatch([download], []));
    assert.deepEqual(await read(), { count: 2, bytes: 3000 });
    runTestSync(store.saveBatch([{ ...download, sizeBytes: 4000, modifiedAt: 2 }], []));
    assert.deepEqual(await read(), { count: 2, bytes: 5000 });
    runTestSync(store.removeSongs([copy, ...saved.trackIds]));
    assert.deepEqual(await read(), { count: 0, bytes: 0 });
  } finally {
    closeTestDatabase(db);
  }
});
