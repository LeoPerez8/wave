/**
 * #3459: a scan's link looks only at the playlists that changed and the songs saved since the last
 * one, and leaves every playlist as linking the whole Library would.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  normalizeTrack,
  replacementDuplicateFix,
  replacementDuplicates,
  scanEnd,
} from "@wave/core";
import {
  appendPlaylistSongs,
  createPlaylist,
  linkPlaylistEntries,
  removePlaylistItems,
  selectPlaylistEntries,
  selectPlaylistLinkScope,
  forgetUnlinkedSongs,
} from "@wave/client/db/playlists";
import { keyPlaylistMatchTitles, storedMatchTitle } from "@wave/client/db/playlistMatchTitles";
import {
  fixReplacementDuplicate,
  selectDuplicateCheckFiles,
} from "@wave/client/db/replacementDuplicates";
import { creditSplits } from "@wave/client/db/credits";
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
const RELEASE = "3.17.0-ti";
const link = (store: Store, release = RELEASE) =>
  Effect.runPromise(store.linkPlaylistEntries(release));

/** The end of a scan that found nothing new or gone: its link, if it decides on one. */
const quietScan = async (store: Store): Promise<number> => {
  const { entries, linked } = await Effect.runPromise(store.playlistLinkRevisions);
  const end = scanEnd({
    saved: 0,
    gone: 0,
    entriesRevision: entries,
    linkedRevision: linked,
    firstScan: false,
  });
  return end.linkEntries ? link(store) : 0;
};

/** The check for songs left twice, each file playing as long as its tags say. */
const checkDuplicates = (db: TestDatabase): number =>
  replacementDuplicates(selectDuplicateCheckFiles(db)).filter((pair) => {
    const fix = replacementDuplicateFix(pair, {
      old: pair.old.durationMs,
      new: pair.new.durationMs,
    });
    return fix.kind === "fix" && fixReplacementDuplicate(db, creditSplits(), fix, 0);
  }).length;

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

/** One file name as an MP3 and an M4A, as a quality replacement cut short leaves a song twice. */
const copy = (
  extension: "mp3" | "m4a",
  durationMs: number,
  {
    title = "Lucky",
    artist = "Radiohead",
  }: { readonly title?: string; readonly artist?: string } = {},
) => ({
  ...file(title, title, artist, durationMs),
  ...normalizeTrack({
    path: `/Music/${title}.${extension}`,
    title,
    artist,
    albumArtist: "Radiohead",
    album: "Album",
    durationMs,
  }),
});

test("an interrupted scan's copy whose file and length went to the kept song still links the entry", () =>
  withStore(async (db, store) => {
    const { playlistId } = createPlaylist(db, "Drive", [streamed("a", "Lucky")], 0);
    await scanSave(store, copy("mp3", 200_000));
    assert.equal(await link(store), 0);

    // Saved, and killed before its link; the next scan finds nothing new.
    await scanSave(store, copy("m4a", 180_000));
    const next = await loadLibraryStore(root, db);
    assert.equal(checkDuplicates(db), 1);
    assert.equal(await quietScan(next), 1);
    assert.deepEqual(sources(db, playlistId), ["library"]);
    assert.equal(await quietScan(next), 0);
  }));

test("a kept song that takes the other copy's length links the entry neither copy was", () =>
  withStore(async (db, store) => {
    const { playlistId } = createPlaylist(db, "Drive", [streamed("a", "Lucky")], 0);
    await link(store);
    // One recording by its album's artist; only the kept copy's artist is the entry's.
    await scanSave(store, copy("mp3", 200_000), copy("m4a", 180_000, { artist: "Blur" }));
    assert.equal(await link(store), 0);

    assert.equal(checkDuplicates(db), 1);
    assert.equal(await quietScan(store), 1);
    assert.deepEqual(sources(db, playlistId), ["library"]);
  }));

test("a release's first link sees the songs an older one saved without noting them", () =>
  withStore(async (db, store) => {
    const { playlistId } = createPlaylist(db, "Drive", [streamed("a", "Lucky")], 0);
    await link(store);
    // After a rollback, a release from before the notes saves a song and is killed.
    await scanSave(store, file("lucky", "Lucky"));
    db.run(sql`DELETE FROM playlist_revisions WHERE playlist_id < ${-(2 ** 40)}`);

    assert.equal(selectPlaylistLinkScope(db, "3.17.1-ti").playlistIds, null);
    assert.equal(await link(store, "3.17.1-ti"), 1);
    assert.deepEqual(sources(db, playlistId), ["library"]);
    // Once per release.
    assert.deepEqual(selectPlaylistLinkScope(db, "3.17.1-ti").playlistIds, []);
  }));

test("a save after another link forgot the song isn't taken for the one this link read", () =>
  withStore(async (db, store) => {
    createPlaylist(db, "Drive", [streamed("a", "Lucky")], 0);
    await link(store);
    const { trackIds } = await scanSave(store, file("x", "Something"));
    const read = selectPlaylistLinkScope(db, RELEASE).unlinked;
    // Meanwhile a download's link forgets it, and a scan saves it again with other tags.
    await Effect.runPromise(store.linkDownloadedEntries(trackIds));
    await scanSave(store, file("x", "Lucky"));
    forgetUnlinkedSongs(db, read);
    assert.equal(await link(store), 1);
  }));

/** Runs [edit] before each of the next [times] transactions: between a link's read and its write. */
const beforeTransactions = (db: TestDatabase, times: number, edit: () => void) => {
  const transaction = db.transaction.bind(db);
  db.transaction = ((...args: Parameters<typeof transaction>) => {
    if (times-- > 0) {
      const wrapped = db.transaction;
      db.transaction = transaction;
      edit();
      db.transaction = wrapped;
    }
    return transaction(...args);
  }) as typeof transaction;
};

test("a tag edit saved while the very first link reads is left to the next link", () =>
  withStore(async (db, store) => {
    const { playlistId } = createPlaylist(db, "Drive", [streamed("a", "Lucky")], 0);
    await scanSave(store, file("x", "Something"));
    beforeTransactions(
      db,
      1,
      () => void Effect.runSync(store.saveTagEdit([file("x", "Lucky")], [])),
    );
    assert.equal(await link(store), 0);
    assert.equal(await quietScan(store), 1);
    assert.deepEqual(sources(db, playlistId), ["library"]);
  }));

test("a whole link whose playlists keep changing reads again off the thread, then leaves it to the next scan", () =>
  withStore(async (db) => {
    const store = await loadLibraryStore(root, db, { offThreadReads: true });
    const { playlistId } = createPlaylist(db, "Drive", [streamed("a", "Lucky")], 0);
    await scanSave(store, file("lucky", "Lucky"), file("nude", "Nude"));
    let n = 0;
    const edit = () =>
      void appendPlaylistSongs(
        db,
        playlistId,
        [streamed(`b${n++}`, n === 1 ? "Nude" : "Creep")],
        0,
      );

    beforeTransactions(db, 3, edit);
    assert.equal(await link(store), 0);
    assert.equal(n, 3);
    // Once is no matter: it reads again and links.
    beforeTransactions(db, 1, edit);
    assert.equal(await quietScan(store), 2);
    assert.deepEqual(sources(db, playlistId), ["library", "library", "stream", "stream", "stream"]);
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
        // A song a playlist streams left twice, neither copy it, and the check that gives the kept
        // one the other's file and length: after a link of its own, or before any.
        async () => {
          const twice = `Twice ${videos}`;
          appendPlaylistSongs(db, pick(playlists), [streamed(`v${videos++}`, twice)], 0);
          const other = copy("m4a", 180_000, { title: twice, artist: pick(artists) });
          await scanSave(store, copy("mp3", 189_000, { title: twice }), other);
          if (random(3) > 0) await link(store);
          if (random(3) > 0) checkDuplicates(db);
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
        if (selectPlaylistLinkScope(db, RELEASE).playlistIds !== null) partial++;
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
