/** #1348: the store's reads leave the JS thread and keep their results, order and snapshots. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { playlistItems } from "@wave/client/db/schema";
import { sql } from "drizzle-orm";

import { loadLibraryStore, loadWorktreeModule } from "../../../bench/fastAgain/store.ts";
import { keptTotalsSettled } from "@wave/client/db/keptPlayTotals";
import { recordPlay } from "@wave/client/db/playHistory";
import { appendPlaylistSongs } from "@wave/client/db/playlists";
import { addStreamedPlays, createFastAgainFixture } from "@wave/client/testing/fastAgainFixture";
import { openTestDatabase, traceQueries } from "@wave/client/testing";

const root = fileURLToPath(new URL("../../../../../", import.meta.url));

/** Argument-free members that write: left out of the read sweep. */
const WRITES = new Set([
  "linkPlaylistEntries",
  "clearRecentSearches",
  "clearRecognizedSongs",
  "clearArtistPhotos",
  "leaveAccount",
  "keptTotalsSteps",
  // Each page updates temporary counters and yields between pages (covered by storage.test.ts).
  "localStorageUsage",
  // The startup job runs it once the first screen settles, before these reads (`app/_layout.tsx`).
  "startupUpkeep",
]);

const appLog = async () => {
  const module = await loadWorktreeModule<typeof import("../../log/slowLibraryReads.ts")>(
    root,
    "apps/mobile/src/log/slowLibraryReads.ts",
  );
  const lines: string[] = [];
  const flush = module.connectLibraryReadLog({ route: () => "/test", write: (l) => lines.push(l) });
  return { lines, flush };
};

test("a Library refresh identifies only the unreadable live copy, excluding a deleted neighbour", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const { db, playlistId } = fixture;
    const store = await loadLibraryStore(root, db, { offThreadReads: true });
    const [bad] = db
      .insert(playlistItems)
      .values({ playlistId, ytSong: "{", orderKey: "z", addedAt: 0, changedAt: 0 })
      .returning({ id: playlistItems.id })
      .all();
    const read = () => Effect.runPromise(store.getPlaylist(playlistId));
    const neighbour = (await read())!.items[0]!;
    db.run(sql`UPDATE playlist_items SET deleted = 1 WHERE id = ${neighbour.itemId}`);
    const detail = await read();
    assert.deepEqual(detail?.omittedKeys, [String(bad!.id)]);
    assert.equal(detail?.incomplete, undefined);
    assert.equal(
      (await Effect.runPromise(store.getPlaylist(playlistId, "files")))?.incomplete,
      true,
    );
    db.run(
      sql`UPDATE playlist_items SET deleted = 1 WHERE playlist_id = ${playlistId} AND yt_song = '{'`,
    );
    assert.equal((await read())?.omittedKeys, undefined);
  } finally {
    fixture.close();
  }
});

test("every read gives what the synchronous store gives, without a statement on the main connection", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const log = await appLog();
    const here = await loadLibraryStore(root, fixture.db);
    const away = await loadLibraryStore(root, fixture.db, { offThreadReads: true });
    await Effect.runPromise(here.startupUpkeep);
    await Effect.runPromise(away.startupUpkeep);
    const window = { from: fixture.now - 30 * 86_400_000, to: fixture.now };
    const artist = fixture.targets.large.artistId;
    const ids = fixture.songIds.slice(0, 40);
    const reads: [string, (store: typeof here) => Effect.Effect<unknown, unknown>][] = [
      ...Object.keys(here)
        .filter((key) => !WRITES.has(key) && Effect.isEffect(here[key as keyof typeof here]))
        .map(
          (key) =>
            [key, (store: typeof here) => store[key as keyof typeof here] as never] as [
              string,
              (store: typeof here) => Effect.Effect<unknown, unknown>,
            ],
        ),
      ["getAlbum", (s) => s.getAlbum(fixture.albumId)],
      ["getArtist", (s) => s.getArtist(artist)],
      ["getPlaylist", (s) => s.getPlaylist(fixture.playlistId)],
      ["songsByIds", (s) => s.songsByIds(ids)],
      ["librarySongs", (s) => s.librarySongs(ids)],
      ["listArtistSongsPage", (s) => s.listArtistSongsPage(artist, { offset: 0, limit: 25 })],
      ["home", (s) => s.home()],
      ["trackPlayTotals", (s) => s.trackPlayTotals(window)],
      ["playedEntityTotals", (s) => s.playedEntityTotals(window)],
      ["recapPlays", (s) => s.recapPlays(window)],
      ["artistPlays", (s) => s.artistPlays(artist, fixture.now)],
      ["listeningHistory", (s) => s.listeningHistory()],
      ["mixSongsPage", (s) => s.mixSongsPage(0)],
    ];
    assert.ok(reads.length > 60);
    for (const [name, read] of reads) {
      const expected = Effect.runSync(read(here));
      const traced = await traceAsync(fixture.db, () => Effect.runPromise(read(away)));
      assert.deepEqual(traced.result, expected, name);
      assert.equal(traced.mainStatements, 0, `${name} read on the main connection`);
    }
    log.flush();
    assert.deepEqual(
      log.lines.filter((line) => line.includes("runs on the JS thread")),
      [],
      "every read replays",
    );
  } finally {
    fixture.close();
  }
});

test("while the kept totals settle, the played totals sum off the thread with the same totals", async () => {
  const fixture = await createFastAgainFixture();
  try {
    addStreamedPlays(fixture.db, 300, fixture.now);
    const log = await appLog();
    const here = await loadLibraryStore(root, fixture.db);
    const away = await loadLibraryStore(root, fixture.db, { offThreadReads: true });
    // Every song owed, as after an upgrade: the totals are summed from the history (#1451).
    fixture.db.run(sql`UPDATE played_songs SET state = 1`);
    assert.equal(keptTotalsSettled(fixture.db), false);
    for (const window of [
      { from: null, to: fixture.now },
      { from: fixture.now - 30 * 86_400_000, to: fixture.now },
    ]) {
      const reads: [string, (store: typeof here) => Effect.Effect<unknown, unknown>][] = [
        ["playedEntityTotals", (s) => s.playedEntityTotals(window)],
        ["playedArtistTotals", (s) => s.playedArtistTotals(window)],
      ];
      for (const [name, read] of reads) {
        const expected = Effect.runSync(read(here));
        const traced = await traceAsync(fixture.db, () => Effect.runPromise(read(away)));
        assert.deepEqual(traced.result, expected, name);
        assert.equal(traced.mainStatements, 0, `${name} read on the main connection`);
      }
    }
    const totals = Effect.runSync(here.playedEntityTotals({ from: null, to: fixture.now }));
    assert.ok(
      totals.artists.some((artist) => typeof artist.id === "string"),
      "online artists",
    );
    log.flush();
    assert.deepEqual(
      log.lines.filter((line) => line.includes("runs on the JS thread")),
      [],
      "both reads replay",
    );
  } finally {
    fixture.close();
  }
});

test("concurrent Home and Stats rankings share the same replay until a write", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db, { offThreadReads: true });
    const window = { from: null, to: fixture.now };
    const [top, all, artists] = await Promise.all([
      Effect.runPromise(store.playedEntityTotals(window, { albums: 2, artists: 2 })),
      Effect.runPromise(
        store.playedEntityTotals({ ...window, to: window.to + 1 }, { albums: 100, artists: 100 }),
      ),
      Effect.runPromise(store.playedArtistTotals(window, 3)),
    ]);
    assert.ok(all.artists.length >= 3);
    assert.deepEqual(top.albums, all.albums.slice(0, 2));
    assert.deepEqual(top.artists, all.artists.slice(0, 2));
    assert.deepEqual(artists, all.artists.slice(0, 3));
    assert.equal(top.albums[0], all.albums[0]);
    assert.equal(artists[0], all.artists[0]);
    addStreamedPlays(fixture.db, 1, fixture.now);
    const after = await Effect.runPromise(store.playedArtistTotals(window));
    assert.ok(after.some((artist) => artist.item.name === "Online artist 0"));
  } finally {
    fixture.close();
  }
});

test("completed rankings reuse only exact windows as plays expire without a write", async () => {
  const db = await openTestDatabase();
  const noon = Date.UTC(2026, 9, 1, 12);
  addStreamedPlays(db, 1, noon);
  const store = await loadLibraryStore(root, db, { offThreadReads: true });
  const read = (offset: number) =>
    Effect.runPromise(
      store.playedArtistTotals({ from: noon + offset, to: noon + offset + 7 * 86_400_000 }, 10),
    );
  const [morning, joined, later, shorter] = await Promise.all([
    read(0),
    read(1),
    read(5 * 3_600_000),
    Effect.runPromise(store.playedArtistTotals({ from: noon + 1, to: noon + 7 * 86_400_000 }, 10)),
  ]);
  assert.equal(joined[0], morning[0]);
  assert.deepEqual(later, []);
  assert.deepEqual(shorter, []);
  assert.ok(morning.length > 0);
  assert.equal((await read(0))[0], morning[0]);
  assert.deepEqual(await read(1), []);
  assert.deepEqual(await read(5 * 3_600_000), []);
});

test("a failed ranking can be retried with the same exact window and no write", async (t) => {
  const db = await openTestDatabase();
  const noon = Date.UTC(2026, 9, 1, 12);
  addStreamedPlays(db, 1, noon);
  const store = await loadLibraryStore(root, db);
  const read = store.playedArtistTotals({ from: null, to: noon }, 10);
  t.mock.method(
    db,
    "all",
    () => {
      throw new Error("temporary read failure");
    },
    { times: 1 },
  );
  assert.ok(Exit.isFailure(await Effect.runPromiseExit(read)));
  assert.ok((await Effect.runPromise(read)).length > 0);
});

test("a built played artist totals effect checks its cache again each time it runs", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const window = { from: null, to: fixture.now };
    await Effect.runPromise(store.playedArtistTotals(window));
    const effect = store.playedArtistTotals(window);
    addStreamedPlays(fixture.db, 1, fixture.now);
    const after = await Effect.runPromise(effect);
    assert.ok(after.some((artist) => artist.item.name === "Online artist 0"));
  } finally {
    fixture.close();
  }
});

/**
 * Runs [read] and counts the statements the main connection ran synchronously
 * for it. The test's read connection runs on the same sql.js client a turn
 * later, from inside `setImmediate`, so only statements in [read]'s own
 * synchronous slices are the main connection's.
 */
const traceAsync = async <A>(
  db: Parameters<typeof traceQueries>[0],
  read: () => Promise<A>,
): Promise<{ result: A; mainStatements: number }> => {
  let promise!: Promise<A>;
  const { queries } = traceQueries(db, () => {
    promise = read();
  });
  // The write stamp (#1588: `databaseWrites`, one pragma row) is the main connection's own count
  // of its writes, so it's read there; it reads no Library data. So is a list's mark (#3458:
  // `markShuffleWrites`), the last row of a TEMP log only that connection has.
  const stamps = queries.filter((query) =>
    /pragma_data_version|\bshuffle_writes?\b|\bshuffle_write_\d/.test(query.sql),
  ).length;
  return { result: await promise, mainStatements: queries.length - stamps };
};

test("reopening a song's details fetches ahead what they asked last time (#2876)", async () => {
  const { songDetailsStore } = await loadWorktreeModule<typeof import("../songDetailsStore.ts")>(
    root,
    "apps/mobile/src/library/songDetailsStore.ts",
  );
  const { libraryStoreAccess } = await loadWorktreeModule<
    typeof import("../libraryStoreAccess.ts")
  >(root, "apps/mobile/src/library/libraryStoreAccess.ts");
  const fixture = await createFastAgainFixture();
  try {
    const run: unknown[] = [];
    const access = libraryStoreAccess(fixture.db as never, undefined);
    const store = songDetailsStore({
      ...access,
      attempt: (operation, read, rows) => {
        run.push(read);
        return access.attempt(operation, read, rows);
      },
    });
    const [one, two] = fixture.songIds;
    for (const trackId of [one!, two!, one!])
      await Effect.runPromise(store.songDetails({ trackId }));
    // A replay knows a read by its function.
    assert.equal(run[0], run[2]);
    assert.notEqual(run[0], run[1]);
  } finally {
    fixture.close();
  }
});

test("a play made since a song's details were read counts when they open again (#2924)", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db, { offThreadReads: true });
    const song = {
      videoId: "v-details",
      title: "Amber",
      artists: ["Night Ferry"],
      album: "Harbour",
      albumId: null,
      durationMs: 180_000,
      artworkUrl: null,
      explicit: false,
    };
    const open = () => traceAsync(fixture.db, () => Effect.runPromise(store.songDetails({ song })));
    const plays: number[] = [];
    for (let at = 0; at < 3; at++) {
      const { result, mainStatements } = await open();
      plays.push(result.plays);
      assert.equal(mainStatements, 0);
      recordPlay(
        fixture.db,
        {
          trackId: `yt:${song.videoId}`,
          context: null,
          startedAt: Date.now(),
          listenedMs: 170_000,
          durationMs: 180_000,
          endReason: "completed",
          counted: true,
          source: "phone",
        },
        false,
        song,
      );
    }
    assert.deepEqual(plays, [0, 1, 2]);
  } finally {
    fixture.close();
  }
});

test("reopening a playlist reuses its reads through the off-thread replay (#1672)", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db, { offThreadReads: true });
    const first = await traceAsync(fixture.db, () =>
      Effect.runPromise(store.getPlaylist(fixture.playlistId)),
    );
    const second = await traceAsync(fixture.db, () =>
      Effect.runPromise(store.getPlaylist(fixture.playlistId)),
    );
    assert.deepEqual(second.result, first.result);
    assert.equal(first.mainStatements, 0);
    assert.equal(second.mainStatements, 0);
  } finally {
    fixture.close();
  }
});

test("overlapping opens of one playlist keep each caller's own entries", async () => {
  const fixture = await createFastAgainFixture();
  try {
    appendPlaylistSongs(
      fixture.db,
      fixture.playlistId,
      fixture.songIds.slice(50, 500).map((trackId) => ({ source: "library" as const, trackId })),
      fixture.now,
    );
    const store = await loadLibraryStore(root, fixture.db, { offThreadReads: true });
    const first = Effect.runPromise(store.getPlaylist(fixture.playlistId));
    for (let turn = 0; turn < 12; turn++)
      await new Promise<void>((resolve) => setImmediate(resolve));
    appendPlaylistSongs(
      fixture.db,
      fixture.playlistId,
      [{ source: "library", trackId: fixture.songIds[500]! }],
      fixture.now + 1,
    );
    const second = Effect.runPromise(store.getPlaylist(fixture.playlistId));
    const [before, after] = await Promise.all([first, second]);

    assert.equal(before?.items.length, 500);
    assert.equal(after?.items.length, 501);
  } finally {
    fixture.close();
  }
});

test("a read after a write sees it, and reads stay in the order they were asked", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const away = await loadLibraryStore(root, fixture.db, { offThreadReads: true });
    const before = await Effect.runPromise(away.listFavorites);
    const target = fixture.songIds.find((id) => !before.some((song) => song.id === id))!;
    Effect.runSync(away.setFavorites([target], true));
    const after = await Effect.runPromise(away.favoriteTrackIds);
    assert.ok([...after].includes(target));

    const order: string[] = [];
    await Promise.all(
      ["first", "second", "third"].map((name) =>
        Effect.runPromise(Effect.tap(away.countTracks, () => Effect.sync(() => order.push(name)))),
      ),
    );
    assert.deepEqual(order, ["first", "second", "third"]);
  } finally {
    fixture.close();
  }
});

test("an effect that must finish in its task still reads synchronously", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const { withSyncLibraryReads } = await loadWorktreeModule<
      typeof import("../syncLibraryReads.ts")
    >(root, "apps/mobile/src/library/syncLibraryReads.ts");
    const away = await loadLibraryStore(root, fixture.db, { offThreadReads: true });
    assert.ok(Exit.isFailure(Effect.runSyncExit(away.countTracks)), "off the thread by default");
    const exit = Effect.runSyncExit(withSyncLibraryReads(away.countTracks));
    assert.ok(Exit.isSuccess(exit));
    assert.equal(exit.value, fixture.size);
  } finally {
    fixture.close();
  }
});

test("DJ mood features read off the thread in one statement each, as the synchronous store reads them (#1532)", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const videoIds = Array.from({ length: 3_700 }, (_, at) => `v${String(at).padStart(5, "0")}`);
    fixture.db.run(sql`INSERT INTO candidate_songs (video_id, song, first_seen_at, last_seen_at)
      SELECT value, '{}', 1, 1 FROM json_each(${JSON.stringify(videoIds)})`);
    // Every fifth a miss, every seventh malformed (no valence), the rest found.
    fixture.db.run(sql`INSERT INTO dj_mood_features
        (video_id, isrc, energy, valence, acousticness, mode, checked_at, failures)
      SELECT value, NULL, CASE WHEN key % 5 = 0 THEN NULL ELSE (key % 100) / 100.0 END,
        CASE WHEN key % 7 = 0 THEN NULL ELSE 0.5 END, 0.3, key % 2, 1, 0
      FROM json_each(${JSON.stringify(videoIds)})`);
    // Library songs downloaded from the first videos go by their stream features.
    for (const [at, id] of fixture.songIds.slice(0, 50).entries())
      fixture.db.run(sql`UPDATE tracks SET video_id = ${videoIds[at]!} WHERE id = ${id}`);
    fixture.db.run(sql`UPDATE candidate_songs SET song=(
      SELECT json_object('title',title,'artists',json_array(artist_credit),'durationMs',duration_ms)
      FROM tracks WHERE tracks.video_id=candidate_songs.video_id)
      WHERE video_id IN (SELECT video_id FROM tracks WHERE video_id IS NOT NULL)`);
    const log = await appLog();
    const here = await loadLibraryStore(root, fixture.db);
    const away = await loadLibraryStore(root, fixture.db, { offThreadReads: true });
    const reads: [
      string,
      (store: typeof here) => Effect.Effect<ReadonlyMap<string, unknown>, unknown>,
    ][] = [
      ["djMoodFeatures", (s) => s.djMoodFeatures([...videoIds, "not kept"])],
      ["djCatalogMoodFeatures", (s) => s.djCatalogMoodFeatures()],
      ["djLibraryMoodFeatures", (s) => s.djLibraryMoodFeatures()],
    ];
    for (const [name, read] of reads) {
      const expected = Effect.runSync(read(here));
      const traced = await traceAsync(fixture.db, () => Effect.runPromise(read(away)));
      assert.deepEqual(traced.result, expected, name);
      assert.equal(traced.mainStatements, 0, `${name} read on the main connection`);
    }
    const catalog = Effect.runSync(here.djMoodFeatures(videoIds));
    assert.equal(catalog.size, videoIds.filter((_, at) => at % 5 !== 0 && at % 7 !== 0).length);
    const found = (_: unknown, at: number) => at % 5 !== 0 && at % 7 !== 0;
    assert.equal(
      Effect.runSync(here.djLibraryMoodFeatures()).size,
      videoIds.slice(0, 50).filter(found).length,
    );
    log.flush();
    assert.deepEqual(
      log.lines.filter((line) => line.includes("runs on the JS thread")),
      [],
    );
  } finally {
    fixture.close();
  }
});

test("saveReleaseDate and saveTypedReleaseDate run on the write path without NotReplayable warnings", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const log = await appLog();
    const away = await loadLibraryStore(root, fixture.db, { offThreadReads: true });
    const trackId = fixture.songIds[0]!;
    const first = Effect.runSyncExit(away.saveReleaseDate(trackId, "1985-06-21"));
    assert.ok(Exit.isSuccess(first), "saveReleaseDate runs synchronously through writeAttempt");
    assert.notEqual(first.value, null);
    const typed = Effect.runSyncExit(away.saveTypedReleaseDate(trackId, "1986"));
    assert.ok(
      Exit.isSuccess(typed),
      "saveTypedReleaseDate runs synchronously through writeAttempt",
    );
    assert.notEqual(typed.value, null);
    const saved = await Effect.runPromise(away.songsByIds([trackId]));
    assert.equal(saved[0]?.releaseDate, "1986");
    log.flush();
    assert.deepEqual(
      log.lines.filter(
        (line) => line.includes("runs on the JS thread") || line.includes("not a plain read"),
      ),
      [],
      "release-date writes must never fall back from the read replay",
    );
  } finally {
    fixture.close();
  }
});
