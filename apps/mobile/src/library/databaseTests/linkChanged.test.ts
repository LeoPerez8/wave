/**
 * #3459: a scan's link looks only at the playlists that changed and the songs saved since the last
 * one, and leaves every playlist as linking the whole Library would.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { normalizeTrack } from "@wave/core";
import {
  appendPlaylistSongs,
  createPlaylist,
  linkPlaylistEntries,
  removePlaylistItems,
  selectPlaylistEntries,
  selectPlaylistLinkScope,
} from "@wave/client/db/playlists";
import { keyPlaylistMatchTitles, storedMatchTitle } from "@wave/client/db/playlistMatchTitles";
import {
  addLibrary,
  closeTestDatabase,
  openTestDatabase,
  snapshotTestDatabase,
  traceQueriesAsync,
  type TestDatabase,
} from "@wave/client/testing";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";

const root = fileURLToPath(new URL("../../../../../", import.meta.url));

type Store = Awaited<ReturnType<typeof loadLibraryStore>>;

const streamed = (videoId: string, title: string, artist = "Radiohead", durationMs = 180_000) =>
  ({
    source: "stream",
    song: {
      videoId,
      title,
      artists: [artist],
      album: "OK Computer",
      albumId: "MPREb_ok",
      durationMs,
      artworkUrl: null,
      explicit: false,
    },
  }) as const;

const file = (name: string, title: string, artist = "Radiohead", durationMs = 180_000) => ({
  ...normalizeTrack({ path: `/Music/${name}.m4a`, title, artist, album: "Album", durationMs }),
  sizeBytes: 1000,
  modifiedAt: 1,
  sampleRate: 44100,
  bitrateKbps: 256,
  artworkHash: null,
  hasLyrics: false,
  explicit: "clean" as const,
});

const scanSave = (store: Store, ...files: ReturnType<typeof file>[]) =>
  Effect.runPromise(store.saveBatch(files, [], [], { linkEntries: false }));
const link = (store: Store) => Effect.runPromise(store.linkPlaylistEntries);

const sources = (db: TestDatabase, playlistId: number) =>
  selectPlaylistEntries(db, playlistId).map((entry) => entry.source);

const withStore = async (run: (db: TestDatabase, store: Store) => Promise<void>) => {
  const db = await openTestDatabase();
  try {
    await run(db, await loadLibraryStore(root, db));
  } finally {
    closeTestDatabase(db);
  }
};

test("after one playlist gains a song, a link reads that playlist's matches alone", () =>
  withStore(async (db, store) => {
    addLibrary(db, { tracks: 400, artists: 10, albums: 20 });
    db.run(sql`UPDATE tracks SET match_title = lower(title)`);
    await scanSave(store, ...Array.from({ length: 60 }, (_, i) => file(`s${i}`, `Song ${i}`)));
    for (let p = 0; p < 5; p++)
      createPlaylist(
        db,
        `P${p}`,
        // Right titles by another artist: read by every whole link, and never a match.
        Array.from({ length: 60 }, (_, i) => streamed(`p${p}-${i}`, `Song ${i}`, "Blur")),
        0,
      );
    const { playlistId } = createPlaylist(db, "Drive", [streamed("a", "Song 1", "Blur")], 0);
    await link(store);

    appendPlaylistSongs(db, playlistId, [streamed("b", "Song 2")], 0);
    const { result, queries } = await traceQueriesAsync(db, () => link(store));
    assert.equal(result, 1);
    const rows = queries.reduce((sum, query) => sum + query.rows, 0);
    assert.ok(rows < 40, `${rows} rows read`);
  }));

test("songs a scan saved before it was cut short are linked by the next, in a new process", () =>
  withStore(async (db, store) => {
    const { playlistId } = createPlaylist(db, "Drive", [streamed("a", "Lucky")], 0);
    await link(store);
    await scanSave(store, file("lucky", "Lucky"));

    const next = await loadLibraryStore(root, db);
    await scanSave(next, file("other", "Other"));
    assert.equal(await link(next), 1);
    assert.deepEqual(sources(db, playlistId), ["library"]);
    // Seen, so not looked at again.
    const { queries } = await traceQueriesAsync(db, () => link(next));
    assert.ok(queries.reduce((sum, query) => sum + query.rows, 0) < 15);
  }));

test("a song saved again while a link reads is left to the next link", () =>
  withStore(async (db, store) => {
    createPlaylist(db, "Drive", [streamed("a", "Lucky")], 0);
    await link(store);
    await scanSave(store, file("x", "Something"));
    const transaction = db.transaction.bind(db);
    // The save lands between the link's read and its write.
    db.transaction = ((...args: Parameters<typeof transaction>) => {
      db.transaction = transaction;
      Effect.runSync(store.saveBatch([file("x", "Lucky")], [], [], { linkEntries: false }));
      return transaction(...args);
    }) as typeof transaction;
    await link(store);
    await link(store);
    assert.equal(
      db.get<{ n: number }>(sql`SELECT count(*) AS n FROM playlist_items
      WHERE track_id IS NOT NULL AND deleted = 0`)?.n,
      1,
    );
  }));

test("a song that loses its file while a link reads leaves the entry to the next best one", () =>
  withStore(async (db, store) => {
    const { playlistId } = createPlaylist(db, "Drive", [streamed("a", "Lucky")], 0);
    await link(store);
    const { trackIds } = await scanSave(store, file("x", "Lucky"), file("y", "Lucky"));
    const transaction = db.transaction.bind(db);
    db.transaction = ((...args: Parameters<typeof transaction>) => {
      db.transaction = transaction;
      db.run(sql`UPDATE tracks SET path = NULL WHERE id = ${Math.min(...trackIds)}`);
      return transaction(...args);
    }) as typeof transaction;
    assert.equal(await link(store), 1);
    assert.deepEqual(sources(db, playlistId), ["library"]);
  }));

/** A repeatable random number in [0, below). */
const seededRandom = (seed: number) => {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
};

/** Every entry as linking leaves it. */
const entries = (db: TestDatabase) =>
  db.all(sql`SELECT id, playlist_id, track_id, yt_song, deleted FROM playlist_items ORDER BY id`);

test("what changed links as the whole Library does, over random edits, scans, syncs and interruptions", async () => {
  const names = ["Lucky", "Nude", "Creep", "Let Down", "..."];
  const notes = ["", "", "", " (Remastered 2011)", " (feat. Thom Yorke)", " (Live)"];
  const artists = ["Radiohead", "Radiohead", "Radiohead", "Blur"];
  let linked = 0;
  let partial = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const random = seededRandom(seed);
    const pick = <T>(from: readonly T[]): T => from[random(from.length)]!;
    const title = () => `${pick(names)}${pick(notes)}`;
    const length = () => 180_000 + (random(4) === 0 ? 9_000 : random(3) * 500);
    await withStore(async (db, first) => {
      let store = first;
      let videos = 0;
      const some = () => streamed(`v${videos++}`, title(), pick(artists), length());
      const playlists = Array.from(
        { length: 4 },
        (_, p) => createPlaylist(db, `P${p}`, [some(), some(), some()], 0).playlistId,
      );
      const retag = () => file(`f${random(14)}`, title(), pick(artists), length());
      // Now and then an entry whose match title isn't kept yet, until the next start keys it.
      const keyed = (ytSong: string) => (random(8) === 0 ? null : storedMatchTitle(ytSong));
      const edits: (() => unknown)[] = [
        () => appendPlaylistSongs(db, pick(playlists), [some()], random(1000)),
        () => {
          const id = pick(playlists);
          const items = selectPlaylistEntries(db, id);
          if (items.length > 0) removePlaylistItems(db, id, [pick(items).itemId], random(1000));
        },
        // A scan's save, a retag among them, whose link may never come.
        () => scanSave(store, retag(), file(`g${random(14)}`, title())),
        () => scanSave(store, retag()),
        // A download's save, then its link (or neither, as the process dies).
        async () => {
          const { trackIds } = await scanSave(store, retag());
          if (random(3) > 0) await Effect.runPromise(store.linkDownloadedEntries(trackIds));
        },
        // A file gone.
        () => db.run(sql`UPDATE tracks SET path = NULL WHERE id = ${random(20) + 1}`),
        // A sync pulls an entry, its song edited, its removal, or its return.
        () => {
          const ytSong = JSON.stringify(some().song);
          db.run(sql`INSERT INTO playlist_items (playlist_id, sync_id, phone_id, yt_song, match_title,
              order_key, added_at, changed_at, deleted)
            VALUES (${pick(playlists)}, lower(hex(randomblob(16))), 'other', ${ytSong},
              ${keyed(ytSong)}, ${`a${random(9)}`}, 0, 0, 0)`);
        },
        () => {
          const ytSong = JSON.stringify(some().song);
          db.run(sql`UPDATE playlist_items SET yt_song = ${ytSong}, match_title = ${keyed(ytSong)},
            track_id = NULL WHERE id = ${random(20) + 1}`);
        },
        () =>
          db.run(sql`UPDATE playlist_items SET deleted = 1 - deleted WHERE id = ${random(20) + 1}`),
        // Wave starts again.
        async () => {
          store = await loadLibraryStore(root, db);
          await keyPlaylistMatchTitles(db, async () => {});
        },
      ];
      for (let round = 0; round < 12; round++) {
        for (let n = random(4); n >= 0; n--) await pick(edits)();
        if (selectPlaylistLinkScope(db).playlistIds !== null) partial++;
        const copy = await snapshotTestDatabase(db)();
        try {
          const whole = copy.transaction((tx) => linkPlaylistEntries(tx as TestDatabase, 5_000));
          assert.equal(await link(store), whole, `seed ${seed}, round ${round}`);
          assert.deepEqual(entries(db), entries(copy), `seed ${seed}, round ${round}`);
          linked += whole;
        } finally {
          closeTestDatabase(copy);
        }
      }
    });
  }
  assert.ok(linked > 50, `${linked} entries linked`);
  assert.ok(partial > 60, `${partial} links of what changed alone`);
});
