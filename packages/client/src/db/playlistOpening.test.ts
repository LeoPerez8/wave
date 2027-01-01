/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";
import { playlistQueueItems, writePlaylistEntrySong, writePlaylistYtSong } from "@wave/core";
import { sql } from "drizzle-orm";
import {
  finishReplaySteps,
  readConnections,
  replayRead,
  sharedReplays,
  yieldReplaysWith,
} from "./offThreadReads.ts";
import {
  finishPlaylistOpening,
  movePlaylistItem,
  removePlaylistItems,
  restorePlaylistItems,
  playlistOpeningSteps,
  readPlaylistOpening,
  selectPlaylist,
  selectPlaylists,
  selectPlaylistsById,
} from "./playlists.ts";
import { playlistWork, resetPlaylistWork } from "./playlistWork.ts";
import {
  addTrack,
  asyncReadClient,
  openTestDatabase,
  traceQueries,
  traceQueriesAsync,
  type TestDatabase,
} from "./testDatabase.ts";
import * as schema from "./schema.ts";

const zero = () => 0;
const reader = (db: TestDatabase) => {
  const connection = readConnections(async () => asyncReadClient(db));
  const replay = sharedReplays(connection, zero);
  const read = async <A>(run: (d: Parameters<typeof selectPlaylist>[0]) => A) =>
    (await replay(run)).value;
  return {
    read,
    async open(id: number, scope: "library" | "files" = "library") {
      const opening = await read((d) => readPlaylistOpening(d, id, scope));
      const worked = await finishReplaySteps(playlistOpeningSteps(opening), zero);
      return read((d) => finishPlaylistOpening(d, worked.value));
    },
  };
};

const song = (ms: number) =>
  writePlaylistYtSong({
    title: "Saved",
    artists: ["Band"],
    album: null,
    artworkUrl: "https://example.org/cover",
    videoId: "saved",
    albumId: null,
    explicit: true,
    durationMs: ms,
  });

const fixture = async (ms: number) => {
  const db = await openTestDatabase();
  const { id } = db
    .insert(schema.playlists)
    .values({ name: "Mix", createdAt: 0, updatedAt: 0, changedAt: 0 })
    .returning()
    .get();
  db.insert(schema.playlistItems)
    .values({ playlistId: id, orderKey: "a0", addedAt: 1, changedAt: 1, ytSong: song(ms) })
    .run();
  const { open, read } = reader(db);
  const check = async () => {
    for (const scope of ["library", "files"] as const)
      assert.deepEqual(await open(id, scope), selectPlaylist(db, id, scope));
    assert.deepEqual(await read(selectPlaylists), selectPlaylists(db));
    assert.deepEqual(
      await read((d) => selectPlaylistsById(d, [id])),
      selectPlaylistsById(db, [id]),
    );
  };
  return { db, id, open, read, check };
};

test("shared replays reuse detail decodes and summaries across opens in each pool", async () => {
  const a = await fixture(10);
  const b = await fixture(20);
  resetPlaylistWork();
  for (const [reader, ms] of [
    [a, 10],
    [b, 20],
    [a, 10],
    [b, 20],
  ] as const) {
    const { open, read, id } = reader;
    assert.equal((await open(id))?.playlist.durationMs, ms);
    assert.equal((await read(selectPlaylists))[0]?.durationMs, ms);
    assert.equal((await read((d) => selectPlaylistsById(d, [id]))).get(id)?.durationMs, ms);
  }
  assert.equal(playlistWork().decoded.get(a.id), 2);
  assert.equal(playlistWork().summarized.get(a.id), 2);
});

test("equal revisions on separate databases never share playlist summaries", async () => {
  const a = await fixture(10);
  const b = await fixture(20);
  for (const { open, read, id, db } of [a, b, a]) {
    const expected = selectPlaylist(db, id);
    assert.deepEqual(await open(id), expected);
    assert.deepEqual(await read((d) => selectPlaylist(d, id)), expected);
  }
});

test("an edit between opening and finishing cannot put old totals under the new revision", async () => {
  const { db, id, read } = await fixture(10);
  const expected = selectPlaylist(db, id);
  const opening = await read((d) => readPlaylistOpening(d, id));
  const worked = await finishReplaySteps(playlistOpeningSteps(opening), zero);
  db.run(
    sql`UPDATE playlist_items SET yt_song = ${song(50).replace("cover", "changed")}, added_at = 55`,
  );
  assert.deepEqual(await read((d) => finishPlaylistOpening(d, worked.value)), expected);
  assert.deepEqual(await read(selectPlaylists), selectPlaylists(db));
});

test("deleted entries keep the SQL-readable dates from the opening", async () => {
  const { db, id, read } = await fixture(10);
  const ytSong = song(20).replace('"artists":["Band"]', '"artists":["Band"],"artists":[2]');
  db.insert(schema.playlistItems)
    .values(
      Array.from({ length: 513 }, (_, i) => ({
        playlistId: id,
        orderKey: "a1",
        syncId: String(i).padStart(3, "0"),
        addedAt: i === 512 ? 22 : 2 + (i % 19),
        changedAt: 1,
        ytSong,
      })),
    )
    .run();
  const before = selectPlaylist(db, id);
  assert.equal(before?.playlist.lastEntryAddedAt, 22);
  assert.equal(before?.items.length, 1);
  const opening = await read((d) => readPlaylistOpening(d, id));
  db.run(sql`UPDATE playlist_items SET deleted = 1`);
  const worked = await finishReplaySteps(playlistOpeningSteps(opening), zero);
  const { result, queries } = await traceQueriesAsync(db, () =>
    read((d) => finishPlaylistOpening(d, worked.value)),
  );
  assert.deepEqual(result, before);
  assert.ok(queries.length <= 4, `finished in ${queries.length} queries`);
});

test("snapshot dates follow SQL for duplicate fields, conflicting and missing tracks", async () => {
  const inverse = song(20).replace('"artists":["Band"]', '"artists":[2],"artists":["Band"]');
  for (const [track, ytSong, expected] of [
    [null, inverse, 1],
    ["local", "bad", 22],
    ["missing", song(20), 1],
    ["missing", null, 1],
  ] as const) {
    const { db, id, read, open } = await fixture(10);
    const trackId = track === "local" ? addTrack(db, { title: "Local" }) : track ? 99999 : null;
    db.run(sql`PRAGMA foreign_keys=OFF`);
    db.run(sql`PRAGMA ignore_check_constraints=ON`);
    db.insert(schema.playlistItems)
      .values({ playlistId: id, orderKey: "a1", addedAt: 22, changedAt: 1, trackId, ytSong })
      .run();
    const before = selectPlaylist(db, id);
    assert.equal(before?.playlist.lastEntryAddedAt, expected);
    const opening = await read((d) => readPlaylistOpening(d, id));
    db.run(sql`UPDATE playlist_items SET deleted = 1`);
    const worked = await finishReplaySteps(playlistOpeningSteps(opening), zero);
    assert.deepEqual(await read((d) => finishPlaylistOpening(d, worked.value)), before);
    assert.deepEqual(await open(id), selectPlaylist(db, id));
    assert.deepEqual(await read(selectPlaylists), selectPlaylists(db));
  }
});

test("overlapping edits, Library changes and deletion preserve each opening's snapshot", async () => {
  for (const scope of ["library", "files"] as const) {
    const { db, id, read, open } = await fixture(10);
    const trackId = addTrack(db, { title: "Local", durationMs: 20, artworkHash: "old" });
    db.insert(schema.playlistItems)
      .values({ playlistId: id, trackId, orderKey: "a1", addedAt: 22, changedAt: 1 })
      .run();
    for (const change of [
      sql`UPDATE tracks SET duration_ms = 77, title = 'New'`,
      sql`UPDATE playlists SET name = 'Renamed', image_path = '/new'`,
      sql`UPDATE playlist_items SET deleted = 1 WHERE track_id IS NOT NULL`,
      sql`UPDATE playlists SET deleted = 1`,
    ]) {
      const before = selectPlaylist(db, id, scope);
      const opening = await read((d) => readPlaylistOpening(d, id, scope));
      db.run(change);
      const after = selectPlaylist(db, id, scope);
      assert.deepEqual(await open(id, scope), after);
      const worked = await finishReplaySteps(playlistOpeningSteps(opening), zero);
      assert.deepEqual(await read((d) => finishPlaylistOpening(d, worked.value)), before);
      assert.deepEqual(await open(id, scope), after);
      assert.deepEqual(await read(selectPlaylists), selectPlaylists(db));
    }
  }
});

test("a mixed Library opening with a known summary transfers each item once and only the tracks separately", async () => {
  const { db, id, open } = await fixture(10);
  const trackId = addTrack(db, {
    title: "Local",
    artist: "Artist",
    album: "Record",
    durationMs: 9876,
    genre: "Folk",
    artworkHash: "cover",
    explicit: "explicit",
    hasLyrics: true,
  });
  db.run(sql`UPDATE tracks SET disc_number=2, track_number=7, year=1998, release_date='1998-06'`);
  db.insert(schema.playlistItems)
    .values({ playlistId: id, trackId, orderKey: "a1", addedAt: 2, changedAt: 3, addedBy: "user" })
    .run();
  selectPlaylists(db);
  const { queries } = traceQueries(db, () => readPlaylistOpening(db, id));
  assert.equal(
    queries.reduce((n, q) => n + q.rows, 0),
    4,
  );
  assert.deepEqual(await open(id), selectPlaylist(db, id));
});

test("a current summary needs no entry durations while mapping its rows", async () => {
  const { db, id, read, open } = await fixture(10);
  const trackId = addTrack(db, { title: "Local", durationMs: 30 });
  db.insert(schema.playlistItems)
    .values({ playlistId: id, trackId, orderKey: "a1", addedAt: 2, changedAt: 3 })
    .run();
  const expected = await open(id);
  const opening = await read((d) => readPlaylistOpening(d, id));
  assert.ok(opening?.scope === "library" && opening.summary);
  let durations = 0;
  const tracks = opening.tracks.map(({ itemId, track }) => ({
    itemId,
    track: {
      ...track,
      get durationMs() {
        durations++;
        return track.durationMs;
      },
    },
  }));
  const { value } = await finishReplaySteps(playlistOpeningSteps({ ...opening, tracks }), zero);
  assert.equal(durations, 0);
  assert.deepEqual(finishPlaylistOpening(db, value), expected);
});

test("a cold detail supplies stream totals even after only Library tracks change", async () => {
  const { db, id, open, read } = await fixture(10);
  const trackId = addTrack(db, { title: "Local", artist: "Band", album: "Disc", durationMs: 30 });
  db.insert(schema.playlistItems)
    .values({ playlistId: id, trackId, orderKey: "a1", addedAt: 0, changedAt: 3 })
    .run();
  const first = await traceQueriesAsync(db, () => open(id));
  // Playlist, two items, one track, one revision, two covers and one local total.
  // A separate stream aggregate would add a seventh statement and a ninth row.
  const rows = first.queries.reduce((count, query) => count + query.rows, 0);
  assert.ok(
    first.queries.length <= 6 && rows <= 8,
    `read ${rows} rows in ${first.queries.length} statements`,
  );
  assert.deepEqual(first.result, selectPlaylist(db, id));
  db.run(sql`UPDATE tracks SET duration_ms=100`);
  const changed = await read(selectPlaylists);
  assert.equal(changed[0]?.durationMs, 110);
  assert.deepEqual(changed, selectPlaylists(db));
  assert.deepEqual(await read((d) => selectPlaylistsById(d, [id])), selectPlaylistsById(db, [id]));
});

test("the last two openings reuse unchanged decodes independently per database", async () => {
  const a = await fixture(10);
  const b = await fixture(10);
  await a.open(a.id);
  resetPlaylistWork();
  await b.open(b.id);
  assert.equal(playlistWork().decoded.get(b.id), 1);
  for (const id of [2, 3]) {
    a.db
      .insert(schema.playlists)
      .values({ id, name: "More " + id, createdAt: 0, updatedAt: 0, changedAt: 0 })
      .run();
    a.db
      .insert(schema.playlistItems)
      .values({ playlistId: id, orderKey: "a0", addedAt: 1, changedAt: 1, ytSong: song(id) })
      .run();
  }
  for (const id of [2, 1, 3, 1, 2]) await a.open(id);
  assert.equal(playlistWork().decoded.get(2), 2);
  assert.equal(playlistWork().decoded.get(1), 1);
  await b.open(1);
  assert.equal(playlistWork().decoded.get(1), 1);
  a.db.run(sql`UPDATE playlist_items SET yt_song=${song(90)} WHERE playlist_id=1`);
  assert.equal((await a.open(1))?.playlist.durationMs, 90);
  assert.equal(playlistWork().decoded.get(1), 2);
});

const listed = {
  title: "Listed",
  artists: ["Band"],
  album: null,
  artworkUrl: "https://example.org/listed",
  durationMs: null,
};
const pending = writePlaylistEntrySong({ source: "unsearched", song: listed });
const unavailable = writePlaylistEntrySong({
  source: "unavailable",
  song: { ...listed, reason: "localFile" },
});

test("a cold opening leaves non-text stored songs to SQL for stream totals", async () => {
  const { db, id, open, read } = await fixture(21);
  db.run(sql`UPDATE playlist_items SET yt_song = x'ff'`);
  assert.deepEqual(await open(id), selectPlaylist(db, id));
  assert.deepEqual(await read(selectPlaylists), selectPlaylists(db));
  db.run(sql`UPDATE playlist_items SET yt_song = CAST(${song(42)} AS BLOB)`);
  assert.deepEqual(await open(id), selectPlaylist(db, id));
  assert.deepEqual(await read(selectPlaylists), selectPlaylists(db));
});

test("both scopes follow the reference for conflicting, missing, malformed and removed entries", async () => {
  const { db, id, open, read, check } = await fixture(21);
  const trackId = addTrack(db, { title: "Local", artist: "Band", artworkHash: "local" });
  const missing = addTrack(db, { title: "Gone" });
  db.run(sql`UPDATE tracks SET path=null WHERE id=${missing}`);
  db.run(sql`PRAGMA foreign_keys=OFF`);
  db.run(sql`PRAGMA ignore_check_constraints=ON`);
  const badFields = JSON.stringify({ ...listed, videoId: "bad", artists: [2] });
  const rows = [
    { trackId },
    { trackId },
    { trackId: missing },
    { trackId: 99999 },
    { trackId, ytSong: song(40) },
    { trackId, ytSong: "bad" },
    { ytSong: "{" },
    { ytSong: badFields },
    { ytSong: pending },
    { ytSong: unavailable },
    { ytSong: song(999), deleted: true },
    { ytSong: '{"durationMs":11,' + song(22).slice(1) },
    { ytSong: JSON.stringify({ ...listed, videoId: "legacy" }) },
  ];
  db.insert(schema.playlistItems)
    .values(
      rows.map((row, i) => ({
        ...row,
        playlistId: id,
        orderKey: "a1",
        syncId: String(i).padStart(3, "0"),
        addedAt: i + 2,
        changedAt: 1,
      })),
    )
    .run();
  db.run(sql`PRAGMA ignore_check_constraints=OFF`);
  db.run(sql`PRAGMA foreign_keys=ON`);
  await check();
  const warm = await read((d) => readPlaylistOpening(d, id, "library"));
  assert.ok(warm?.scope === "library" && warm.summary);
  const { value } = await finishReplaySteps(playlistOpeningSteps(warm), zero);
  assert.deepEqual(await read((d) => finishPlaylistOpening(d, value)), selectPlaylist(db, id));
  db.run(sql`UPDATE tracks SET duration_ms=300`);
  assert.deepEqual(await read(selectPlaylists), selectPlaylists(db));
  await check();
  db.run(sql`UPDATE playlist_items SET deleted=1`);
  await check();
  db.run(sql`UPDATE playlists SET deleted=1`);
  await check();
  assert.equal(await open(id + 1), null);
});

test("summary first, reorder, removal, restoration and simultaneous revisions agree with the reference", async () => {
  const { db, id, read, check } = await fixture(10);
  const trackId = addTrack(db, { title: "Local", artworkHash: "local" });
  const item = db
    .insert(schema.playlistItems)
    .values({ playlistId: id, trackId, orderKey: "a1", addedAt: 2, changedAt: 2 })
    .returning()
    .get();
  assert.deepEqual(await read(selectPlaylists), selectPlaylists(db));
  await check();
  movePlaylistItem(db, id, item.id, 0, 5);
  await check();
  const removal = removePlaylistItems(db, id, [item.id], 6);
  await check();
  restorePlaylistItems(db, removal, 7);
  await check();
  db.run(sql`UPDATE tracks SET duration_ms=101`);
  db.run(sql`UPDATE playlist_items SET changed_at=9,yt_song=${song(30)} WHERE track_id IS NULL`);
  await check();
  db.run(sql`UPDATE tracks SET duration_ms=202`);
  assert.equal((await read(selectPlaylists))[0]?.durationMs, 232);
  await check();
});

test("4,096 mixed entries yield during track mapping and decoding, with no extra rows for stored songs", async () => {
  const { db, id } = await fixture(10);
  const trackId = addTrack(db, { title: "Local", artworkHash: "local" });
  const stored = [song(10), pending, unavailable, "bad"];
  for (let start = 1; start < 4096; start += 64) {
    db.insert(schema.playlistItems)
      .values(
        Array.from({ length: Math.min(64, 4096 - start) }, (_, offset) => {
          const i = start + offset;
          return {
            playlistId: id,
            orderKey: String(i % 101),
            syncId: "entry" + i,
            addedAt: i % 23,
            changedAt: i,
            ...(i % 2 ? { trackId } : { ytSong: stored[(i / 2) % 4] }),
          };
        }),
      )
      .run();
  }
  const expected = selectPlaylist(db, id);
  const { queries } = traceQueries(db, () => readPlaylistOpening(db, id));
  assert.equal(
    queries.reduce((n, q) => n + q.rows, 0),
    1 + 4096 + 2048,
  );
  const connection = readConnections(async () => asyncReadClient(db));
  let ticks = 0,
    yields = 0;
  const clock = () => (ticks += 10);
  yieldReplaysWith(async () => {
    yields++;
  });
  try {
    resetPlaylistWork();
    const cold = await traceQueriesAsync(db, () =>
      replayRead(connection, (d) => readPlaylistOpening(d, id), clock),
    );
    const { value } = cold.result;
    // Repeated covers transfer at most four tiles on this playlist.
    const rows = cold.queries.reduce((n, q) => n + q.rows, 0);
    assert.ok(rows <= 1 + 4096 + 2048 + 4, `transferred ${rows} rows`);
    assert.ok(yields >= 2047);
    yields = 0;
    const worked = await finishReplaySteps(playlistOpeningSteps(value), clock);
    assert.ok(yields >= 4096 / 32);
    assert.equal(playlistWork().decoded.get(id), 2048);
    const detail = (
      await replayRead(connection, (d) => finishPlaylistOpening(d, worked.value), clock)
    ).value;
    assert.deepEqual(detail, expected);
    assert.ok(detail && expected);
    assert.deepEqual(playlistQueueItems(detail.items), playlistQueueItems(expected.items));
    // Rebuild from the retained streams and the new file lengths, before any detail recount.
    db.run(sql`UPDATE tracks SET duration_ms=200`);
    assert.deepEqual(
      (await replayRead(connection, selectPlaylists, clock)).value,
      selectPlaylists(db),
    );
  } finally {
    yieldReplaysWith(() => new Promise((resolve) => setTimeout(resolve, 0)));
  }
});

test("stale openings check ambiguous rows once in bounded steps, even on a learned replay", async () => {
  const { db, id, read } = await fixture(10);
  const duplicate = song(20).replace('"artists":["Band"]', '"artists":["Band"],"artists":[2]');
  db.run(sql`WITH RECURSIVE numbers(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM numbers WHERE i<4096)
    INSERT INTO playlist_items (playlist_id, order_key, sync_id, added_at, changed_at, phone_id, yt_song)
    SELECT ${id}, 'a1', printf('%04d', i), i, 1, 'phone', ${duplicate} FROM numbers`);
  const before = selectPlaylist(db, id);
  const opening = await read((d) => readPlaylistOpening(d, id));
  const { value } = await finishReplaySteps(playlistOpeningSteps(opening), zero);
  assert.ok(value?.snapshot.uncertain);
  db.run(sql`UPDATE playlist_items SET deleted = 1`);
  let visits = 0;
  const uncertain = new Proxy(value.snapshot.uncertain, {
    get(rows, key, receiver) {
      if (typeof key === "string" && /^\d+$/.test(key)) visits++;
      return Reflect.get(rows, key, receiver);
    },
  });
  const opened = { ...value, snapshot: { ...value.snapshot, uncertain } };
  const work: number[] = [];
  const finish = (d: Parameters<typeof finishPlaylistOpening>[0]) => {
    const start = visits;
    try {
      return finishPlaylistOpening(d, opened);
    } finally {
      work.push(visits - start);
    }
  };
  for (let run = 0; run < 2; run++) {
    visits = 0;
    work.length = 0;
    const { result, queries } = await traceQueriesAsync(db, () => read(finish));
    assert.deepEqual(result, before);
    assert.equal(visits, 4096);
    assert.ok(Math.max(...work) <= 256);
    assert.equal(queries.length, 17);
  }
  assert.deepEqual(finishPlaylistOpening(db, opened), before);
});

test("two stale openings of the same playlist keep their own dates in one replay", async () => {
  const { db, id, read, open } = await fixture(10);
  const duplicate = song(20).replace('"artists":["Band"]', '"artists":["Band"],"artists":[2]');
  db.run(sql`UPDATE playlist_items SET yt_song = ${duplicate}, added_at = 22, changed_at = 2`);
  const capture = async () => {
    const expected = selectPlaylist(db, id);
    const opening = await read((d) => readPlaylistOpening(d, id));
    const { value } = await finishReplaySteps(playlistOpeningSteps(opening), zero);
    return { expected, value };
  };
  const a = await capture();
  db.run(
    sql`UPDATE playlist_items SET yt_song = ${duplicate.replace("Saved", "Edited")}, added_at = 33, changed_at = 3`,
  );
  const b = await capture();
  db.run(sql`UPDATE playlist_items SET yt_song = ${song(40)}, added_at = 44, changed_at = 4`);
  assert.equal(a.expected?.playlist.lastEntryAddedAt, 22);
  assert.equal(b.expected?.playlist.lastEntryAddedAt, 33);
  const both = (d: Parameters<typeof finishPlaylistOpening>[0]) => [
    finishPlaylistOpening(d, a.value),
    finishPlaylistOpening(d, b.value),
    finishPlaylistOpening(d, a.value),
  ];
  for (let run = 0; run < 2; run++) {
    const { result, queries } = await traceQueriesAsync(db, () => read(both));
    assert.deepEqual(result, [a.expected, b.expected, a.expected]);
    assert.equal(queries.length, 3);
  }
  assert.deepEqual(await open(id), selectPlaylist(db, id));
});
