/**
 * #1650: a downloaded song becomes the playlists' YT Music entries it is, as before, but the
 * entries are read and matched off the JS thread: only the short write runs on the main
 * connection, never the read of every streamed entry (seconds on the weak phone).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import {
  appendPlaylistSongs,
  createPlaylist,
  selectPlaylistEntries,
} from "@wave/client/db/playlists";
import {
  addLibrary,
  addTrack,
  closeTestDatabase,
  openTestDatabase,
  traceQueries,
} from "@wave/client/testing";

import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";

const root = fileURLToPath(new URL("../../../../../", import.meta.url));

const streamed = (videoId: string, title: string) =>
  ({
    source: "stream",
    song: {
      videoId,
      title,
      artists: ["Radiohead"],
      album: "In Rainbows",
      albumId: "MPREb_ir",
      durationMs: 180_000,
      artworkUrl: null,
      explicit: false,
    },
  }) as const;

test("a download's entries link off the JS thread: the main connection never reads the streamed entries", async () => {
  const db = await openTestDatabase();
  try {
    addLibrary(db, { tracks: 200, artists: 10, albums: 20 });
    const drive = createPlaylist(
      db,
      "Drive",
      [streamed("a", "Lucky"), streamed("b", "Reckoner")],
      0,
    );
    const night = createPlaylist(
      db,
      "Night",
      [streamed("c", "Nude"), streamed("d", "Reckoner")],
      0,
    );
    const store = await loadLibraryStore(root, db, { offThreadReads: true });
    // The download lands: its song is in the Library, and Night already holds it too.
    const reckoner = addTrack(db, { title: "Reckoner", artist: "Radiohead", durationMs: 180_000 });
    appendPlaylistSongs(db, night.playlistId, [{ source: "library", trackId: reckoner }], 0);

    // What runs inside the Library's write transactions, which hold the JS thread on the phone.
    const written: string[] = [];
    const transaction = db.transaction.bind(db);
    db.transaction = ((write: Parameters<typeof transaction>[0], config) =>
      transaction((tx) => {
        const { result, queries } = traceQueries(db, () => write(tx));
        written.push(...queries.map((query) => query.sql));
        return result;
      }, config)) as typeof db.transaction;
    const linked = await Effect.runPromise(store.linkDownloadedEntries([reckoner])).finally(() => {
      db.transaction = transaction;
    });

    assert.equal(linked, 2);
    assert.deepEqual(
      selectPlaylistEntries(db, drive.playlistId).map((entry) => entry.source),
      ["stream", "library"],
    );
    // Night's YT Music copy goes rather than holding the song twice.
    assert.deepEqual(
      selectPlaylistEntries(db, night.playlistId).map((entry) => entry.source),
      ["stream", "library"],
    );
    assert.ok(written.length > 0, "the link wrote in a transaction");
    const entryReads = written.filter((text) => /^select[\s\S]*yt_song/i.test(text));
    assert.deepEqual(entryReads, [], "the streamed entries were read inside the write");
  } finally {
    closeTestDatabase(db);
  }
});

test("a download whose song no entry is links nothing", async () => {
  const db = await openTestDatabase();
  try {
    addLibrary(db, { tracks: 50, artists: 5, albums: 5 });
    createPlaylist(db, "Drive", [streamed("a", "Lucky")], 0);
    const store = await loadLibraryStore(root, db, { offThreadReads: true });
    const other = addTrack(db, { title: "Weird Fishes", artist: "Radiohead", durationMs: 300_000 });
    assert.equal(await Effect.runPromise(store.linkDownloadedEntries([other])), 0);
    assert.equal(await Effect.runPromise(store.linkDownloadedEntries([])), 0);
  } finally {
    closeTestDatabase(db);
  }
});
