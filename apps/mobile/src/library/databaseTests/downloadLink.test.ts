/**
 * #1650: a downloaded song becomes the playlists' YT Music entries it is, as before, but never by
 * reading every streamed entry on the JS thread (seconds on the weak phone). #1661: with every
 * entry keyed by its match title, the save links in its transaction, reading only the entries
 * with its song's match title; entries from before match titles link off the JS thread.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import { finishSteps, normalizeTrack } from "@wave/core";
import { keyPlaylistMatchTitles } from "@wave/client/db/playlistMatchTitles";
import { playlistItems } from "@wave/client/db/schema";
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

import { runTestSync } from "../../lib/steppedTesting.ts";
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

const downloaded = (title: string) => ({
  ...normalizeTrack({
    path: `/Wave/${title}.m4a`,
    title,
    artist: "Radiohead",
    album: "In Rainbows",
    durationMs: 180_000,
  }),
  sizeBytes: 1000,
  modifiedAt: 1,
  sampleRate: 44100,
  bitrateKbps: 256,
  artworkHash: null,
  hasLyrics: false,
  explicit: "clean" as const,
});

test("with keyed entries, a download's save links in its transaction, reading only its song's entries", async () => {
  const db = await openTestDatabase();
  try {
    addLibrary(db, { tracks: 200, artists: 10, albums: 20 });
    const songs = Array.from({ length: 2000 }, (_, i) => streamed(`u${i}`, `Other ${i}`));
    createPlaylist(db, "Archive", songs, 0);
    const drive = createPlaylist(
      db,
      "Drive",
      [streamed("a", "Lucky"), streamed("b", "Reckoner")],
      0,
    );
    const store = await loadLibraryStore(root, db, { offThreadReads: true });
    assert.equal(await Effect.runPromise(store.playlistEntriesKeyed), true);

    const { result, queries } = traceQueries(db, () =>
      runTestSync(store.saveBatch([downloaded("Reckoner")], [], [], { linkEntries: true })),
    );

    assert.equal(result.trackIds.length, 1);
    assert.deepEqual(
      selectPlaylistEntries(db, drive.playlistId).map((entry) => entry.source),
      ["stream", "library"],
    );
    const entryReads = queries.filter((query) =>
      /^select[\s\S]*"yt_song"[\s\S]*from "playlist_items"/i.test(query.sql),
    );
    // The entry is the downloaded song's own (#2475), so linking by song may take it first.
    assert.ok(
      entryReads.reduce((sum, query) => sum + query.rows, 0) <= 1,
      "only Reckoner's entry was read, not the 2,000 others",
    );
  } finally {
    closeTestDatabase(db);
  }
});

test("entries from before match titles aren't keyed until the launch's upkeep keys them", async () => {
  const db = await openTestDatabase();
  try {
    createPlaylist(db, "Drive", [streamed("a", "Lucky")], 0);
    db.update(playlistItems).set({ matchTitle: null }).run();
    const store = await loadLibraryStore(root, db, { offThreadReads: true });
    assert.equal(await Effect.runPromise(store.playlistEntriesKeyed), false);
    await keyPlaylistMatchTitles(db, async () => {});
    assert.equal(await Effect.runPromise(store.playlistEntriesKeyed), true);
  } finally {
    closeTestDatabase(db);
  }
});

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
      1,
    );
    const store = await loadLibraryStore(root, db, { offThreadReads: true });
    // The upkeep has linked the entries: while some wait, a download links its own in its write.
    finishSteps(await Effect.runPromise(store.playlistItemSongsSteps(() => {})));
    // The download lands: its song is in the Library, and Night held it before its streamed copy.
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
