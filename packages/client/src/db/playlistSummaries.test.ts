/// <reference types="node" />
/**
 * Library › Playlists and a playlist's page while one playlist changes (an
 * import filling it, #308): the others' mosaics and totals come from what was
 * worked out before, and every kind of write still shows.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import {
  EMPTY_SYNC_TABLES,
  sortPlaylistsForAdd,
  type PlaylistSong,
  type YtAlbumSong,
} from "@wave/core";
import { eq, sql } from "drizzle-orm";

import {
  addToPlaylist,
  createPlaylist,
  linkPlaylistEntries,
  removePlaylistItems,
  replacePlaylistSongs,
  restorePlaylistItems,
  selectPlaylist,
  selectPlaylistCovers,
  selectPlaylistEntries,
  selectPlaylists,
  selectPlaylistTotals,
} from "./playlists.ts";
import { playlistWork, resetPlaylistWork } from "./playlistWork.ts";
import * as schema from "./schema.ts";
import { applyPulledPage, joinAccount } from "./syncRows.ts";
import {
  addTrack,
  migrateTestDatabase,
  openTestDatabase,
  tracePlaylistVisits,
  traceQueries,
  type TestDatabase,
} from "./testDatabase.ts";
import { deleteTracksById } from "./tracks.ts";

let db: TestDatabase;
const ids: Record<string, number> = {};
let filling: number;
let other: number;

const yt = (videoId: string, fields: Partial<YtAlbumSong> = {}): YtAlbumSong => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["Radiohead"],
  album: "OK Computer",
  albumId: null,
  durationMs: 100_000,
  artworkUrl: `https://yt/${videoId}`,
  explicit: false,
  ...fields,
});
const stream = (song: YtAlbumSong): PlaylistSong => ({ source: "stream", song });
const library = (title: string): PlaylistSong => ({ source: "library", trackId: ids[title] ?? -1 });

const newPlaylist = (name: string): number =>
  db
    .insert(schema.playlists)
    .values({ name, createdAt: 0, updatedAt: 0, changedAt: 0 })
    .returning()
    .get().id;

/** Each playlist's name, song count, length and first thumbnail, as Library › Playlists lists it. */
const listed = () =>
  selectPlaylists(db).map((row) => [row.name, row.trackCount, row.durationMs, row.thumbPaths[0]]);

const summarized = (): Record<number, number> => Object.fromEntries(playlistWork().summarized);

const pulledEntries = (playlistEntries: typeof EMPTY_SYNC_TABLES.playlistEntries) => ({
  ...EMPTY_SYNC_TABLES,
  playlistEntries,
  cursor: "c1",
  more: false,
});

beforeEach(async () => {
  db = await openTestDatabase();
  ids.Airbag = addTrack(db, { title: "Airbag", durationMs: 200_000, artworkHash: "ok" });
  ids.Bloom = addTrack(db, { title: "Bloom", album: "TKOL", durationMs: 300_000 });
  filling = newPlaylist("Filling");
  other = newPlaylist("Other");
  addToPlaylist(db, other, [stream(yt("o1")), library("Airbag")], 0);
  addToPlaylist(db, filling, [stream(yt("f1"))], 0);
  selectPlaylists(db);
  resetPlaylistWork();
});

describe("Library › Playlists while one playlist fills", () => {
  test("newest dates ignore unreadable entries and refresh only the stale playlist", () => {
    addToPlaylist(db, filling, [stream(yt("readable"))], 10);
    selectPlaylists(db);
    resetPlaylistWork();
    const unreadable = ["not json", JSON.stringify({ ...yt("broken"), artists: [2] })];
    unreadable.forEach((ytSong, i) => {
      db.insert(schema.playlistItems)
        .values({
          playlistId: filling,
          ytSong,
          orderKey: `b${i}`,
          addedAt: 100 + i,
          changedAt: 100,
        })
        .run();
    });
    const changed = traceQueries(db, () => selectPlaylists(db));
    assert.equal(changed.result.find((row) => row.id === filling)?.lastEntryAddedAt, 10);
    assert.deepEqual(summarized(), { [filling]: 1 });
    const latest = changed.queries.find((query) => /max\(.*added_at/i.test(query.sql));
    assert.ok(latest);
    assert.equal(latest.rows, 1, "only the stale playlist contributes a newest date");
    assert.ok(
      latest.plan.some((step) => /SEARCH.*(?:playlist_items|pi).*playlist_order_idx/i.test(step)),
    );
    const unchanged = traceQueries(db, () => selectPlaylists(db));
    assert.equal(
      unchanged.queries.some((query) => /playlist_items/i.test(query.sql)),
      false,
    );

    const readable = selectPlaylistEntries(db, filling);
    removePlaylistItems(
      db,
      filling,
      readable.map((entry) => entry.itemId),
      200,
    );
    const empty = selectPlaylists(db).find((row) => row.id === filling);
    assert.equal(empty?.trackCount, 0);
    assert.equal(empty?.lastEntryAddedAt, null);
    const made = createPlaylist(db, "Created later", [], 5);
    assert.equal(sortPlaylistsForAdd(selectPlaylists(db))[0]?.id, made.playlistId);
  });

  test("the list remembers the newest entry's added date after an addition", () => {
    addToPlaylist(db, filling, [stream(yt("newest"))], 30);
    assert.equal(selectPlaylists(db).find((row) => row.id === filling)?.lastEntryAddedAt, 30);
  });

  test("a Library entry whose track is gone contributes no newest date", () => {
    const made = createPlaylist(db, "Missing track", [library("Bloom")], 15);
    // Model an orphan left by a database written without foreign-key enforcement.
    db.run(sql`PRAGMA foreign_keys = OFF`);
    try {
      db.insert(schema.playlistItems)
        .values({
          playlistId: made.playlistId,
          trackId: -1,
          orderKey: "b0",
          addedAt: 100,
          changedAt: 100,
        })
        .run();
    } finally {
      db.run(sql`PRAGMA foreign_keys = ON`);
    }
    assert.equal(
      selectPlaylists(db).find((row) => row.id === made.playlistId)?.lastEntryAddedAt,
      15,
    );
    const readable = selectPlaylistEntries(db, made.playlistId);
    assert.equal(readable.length, 1);
    removePlaylistItems(
      db,
      made.playlistId,
      readable.map((entry) => entry.itemId),
      200,
    );
    assert.equal(selectPlaylistTotals(db, made.playlistId).has(made.playlistId), false);
    const rows = selectPlaylists(db);
    const empty = rows.find((row) => row.id === made.playlistId);
    assert.equal(empty?.trackCount, 0);
    assert.equal(empty?.lastEntryAddedAt, null);
    assert.equal(sortPlaylistsForAdd(rows)[0]?.id, made.playlistId);
  });

  test("removing the newest entry moves the card back, and Undo restores its added date", () => {
    addToPlaylist(db, filling, [stream(yt("older"))], 10);
    addToPlaylist(db, other, [library("Bloom")], 20);
    addToPlaylist(db, filling, [stream(yt("newest"))], 30);
    const order = () => sortPlaylistsForAdd(selectPlaylists(db)).map((row) => row.id);
    assert.deepEqual(order(), [filling, other]);
    const newest = selectPlaylistEntries(db, filling).at(-1)!;
    const removal = removePlaylistItems(db, filling, [newest.itemId], 40);
    assert.deepEqual(order(), [other, filling]);
    assert.equal(selectPlaylist(db, filling)?.playlist.lastEntryAddedAt, 10);
    restorePlaylistItems(db, removal, 50);
    assert.deepEqual(order(), [filling, other]);
    assert.equal(selectPlaylist(db, filling)?.playlist.lastEntryAddedAt, 30);
  });

  test("an empty playlist uses creation again after its last entry is removed", () => {
    const made = createPlaylist(db, "New", [], 15);
    const entryDate = () =>
      selectPlaylists(db).find((row) => row.id === made.playlistId)?.lastEntryAddedAt;
    assert.equal(entryDate(), null);
    addToPlaylist(db, made.playlistId, [library("Bloom")], 25);
    assert.equal(entryDate(), 25);
    const entries = selectPlaylistEntries(db, made.playlistId);
    removePlaylistItems(
      db,
      made.playlistId,
      entries.map((entry) => entry.itemId),
      35,
    );
    assert.equal(entryDate(), null);
    assert.equal(sortPlaylistsForAdd(selectPlaylists(db))[0]?.id, made.playlistId);
  });

  test("an import's Replace counts as additions, including unsearched and unavailable songs", () => {
    replacePlaylistSongs(
      db,
      other,
      [
        {
          source: "unsearched",
          song: {
            title: "Unsearched",
            artists: [],
            album: null,
            durationMs: null,
            artworkUrl: null,
          },
        },
        {
          source: "unavailable",
          song: {
            reason: "notFound",
            title: "Unavailable",
            artists: [],
            album: null,
            durationMs: null,
            artworkUrl: null,
          },
        },
      ],
      60,
    );
    const rows = selectPlaylists(db);
    assert.equal(rows.find((row) => row.id === other)?.lastEntryAddedAt, 60);
    assert.equal(sortPlaylistsForAdd(rows)[0]?.id, other);
    replacePlaylistSongs(db, other, [], 70);
    assert.equal(selectPlaylists(db).find((row) => row.id === other)?.lastEntryAddedAt, null);
  });

  test("opening the remembered list again reads no entries, and an edit recomputes only its playlist", () => {
    const unchanged = traceQueries(db, () => sortPlaylistsForAdd(selectPlaylists(db)));
    assert.equal(
      unchanged.queries.some((query) => /playlist_items/i.test(query.sql)),
      false,
    );
    addToPlaylist(db, filling, [stream(yt("newest"))], 30);
    const changed = traceQueries(db, () => sortPlaylistsForAdd(selectPlaylists(db)));
    assert.deepEqual(summarized(), { [filling]: 1 });
    const latest = changed.queries.find((query) => /max\(.*added_at/i.test(query.sql));
    assert.ok(latest);
    assert.ok(
      latest.plan.some((step) => /SEARCH.*(?:playlist_items|pi).*playlist_order_idx/i.test(step)),
      latest.plan.join("\n"),
    );
    assert.equal(changed.result[0]?.id, filling);
  });

  test("an addition works out that playlist's mosaic and totals again, not the others'", () => {
    addToPlaylist(db, filling, [stream(yt("f2")), library("Bloom")], 1);
    assert.deepEqual(listed(), [
      ["Filling", 3, 500_000, "https://yt/f1"],
      ["Other", 2, 300_000, "https://yt/o1"],
    ]);
    assert.deepEqual(summarized(), { [filling]: 1 });
    assert.equal(playlistWork().decoded.get(other), undefined);
  });

  test("nothing changed, nothing is worked out again", () => {
    listed();
    assert.deepEqual(summarized(), {});
  });

  test("the page counts its songs as the list does", () => {
    db.insert(schema.playlistItems)
      .values({ playlistId: filling, ytSong: "not json", orderKey: "a9", addedAt: 0, changedAt: 0 })
      .run();
    addToPlaylist(db, filling, [library("Bloom"), stream(yt("f2", { durationMs: null }))], 1);
    const page = selectPlaylist(db, filling)?.playlist;
    assert.deepEqual([page?.trackCount, page?.durationMs], [3, 400_000]);
    assert.deepEqual(selectPlaylistTotals(db, filling).get(filling), {
      trackCount: 3,
      durationMs: 400_000,
      unavailableCount: 0,
      unknownLengthCount: 1,
    });
  });

  test("the page and the list share what was worked out", () => {
    addToPlaylist(db, filling, [stream(yt("f2"))], 1);
    const page = selectPlaylist(db, filling)?.playlist;
    assert.deepEqual([page?.trackCount, page?.durationMs], [2, 200_000]);
    listed();
    assert.deepEqual(summarized(), { [filling]: 1 });
  });

  test("a removal shows", () => {
    const [first] = selectPlaylistEntries(db, other);
    removePlaylistItems(db, other, [first?.itemId ?? -1], 1);
    assert.deepEqual(listed()[1], ["Other", 1, 200_000, "/covers/ok.thumb.jpg"]);
  });

  test("a YT Music entry the Library gains shows as that song", () => {
    const lucky = addTrack(db, {
      title: "Song o1",
      artist: "Radiohead",
      album: "Lucky",
      durationMs: 101_000,
      artworkHash: "lucky",
    });
    assert.equal(linkPlaylistEntries(db, 1, [lucky]), 1);
    assert.deepEqual(listed()[1], ["Other", 2, 301_000, "/covers/lucky.thumb.jpg"]);
  });

  test("a Library song's new length and its album's new cover show", () => {
    const solo = newPlaylist("Solo");
    addToPlaylist(db, solo, [library("Airbag")], 0);
    listed();
    resetPlaylistWork();
    db.update(schema.tracks)
      .set({ durationMs: 210_000 })
      .where(eq(schema.tracks.id, ids.Airbag ?? -1))
      .run();
    assert.deepEqual(listed()[2], ["Solo", 1, 210_000, "/covers/ok.thumb.jpg"]);
    db.run(
      sql`INSERT INTO artwork (hash, path, thumb_path, palette) VALUES ('new', '/n', '/n.thumb', '{}')`,
    );
    db.run(sql`UPDATE albums SET artwork_hash = 'new'`);
    assert.deepEqual(listed()[2], ["Solo", 1, 210_000, "/n.thumb"]);
    db.run(sql`UPDATE artwork SET thumb_path = '/n2.thumb'`);
    assert.deepEqual(listed()[2], ["Solo", 1, 210_000, "/n2.thumb"]);
  });

  test("a Library song that leaves with its entries takes them along", () => {
    deleteTracksById(db, [ids.Airbag ?? -1]);
    assert.deepEqual(listed()[1], ["Other", 1, 100_000, "https://yt/o1"]);
  });

  test("entries pulled from the Wave account show", () => {
    db.run(sql`INSERT INTO playlist_items
      (playlist_id, sync_id, yt_song, order_key, added_at, changed_at, phone_id, pushed)
      VALUES (${other}, 'pulled', ${JSON.stringify(yt("p1", { durationMs: 5_000 }))}, 'a9', 0, 7,
        'another phone', 1)`);
    assert.deepEqual(listed()[1], ["Other", 3, 305_000, "https://yt/o1"]);
  });

  test("a synced addition uses its original added date, and a synced removal falls back", () => {
    addToPlaylist(db, filling, [library("Bloom")], 20);
    const playlistId = db
      .select()
      .from(schema.playlists)
      .where(eq(schema.playlists.id, other))
      .get()!.syncId;
    const stamp = { id: "remote-entry", changedAt: 90, phoneId: "another phone" };
    applyPulledPage(
      db,
      pulledEntries([
        {
          ...stamp,
          deleted: false,
          playlistId,
          songId: null,
          ytSong: JSON.stringify(yt("remote")),
          orderKey: "a9",
          addedAt: 30,
        },
      ]),
      new Map(),
      100,
    );
    const order = () => sortPlaylistsForAdd(selectPlaylists(db)).map((row) => row.id);
    assert.deepEqual(order(), [other, filling]);
    assert.equal(selectPlaylist(db, other)?.playlist.lastEntryAddedAt, 30);
    applyPulledPage(
      db,
      pulledEntries([{ ...stamp, changedAt: 110, deleted: true }]),
      new Map(),
      120,
    );
    assert.deepEqual(order(), [filling, other]);
    assert.equal(selectPlaylist(db, other)?.playlist.lastEntryAddedAt, 0);
  });

  test("marking every row to go up again (joining an account) works nothing out again", () => {
    joinAccount(db, "account");
    listed();
    assert.deepEqual(summarized(), {});
  });
});

describe("the filling playlist's page", () => {
  const shown = (id: number) =>
    selectPlaylistEntries(db, id).map((entry) =>
      entry.source === "library" ? entry.track.title : `yt:${entry.song.title}`,
    );

  test("read again, decodes only the entries added since", () => {
    addToPlaylist(db, filling, [stream(yt("f2")), stream(yt("f3"))], 1);
    shown(filling);
    resetPlaylistWork();
    addToPlaylist(db, filling, [stream(yt("f4")), library("Bloom")], 2);
    assert.deepEqual(shown(filling), [
      "yt:Song f1",
      "yt:Song f2",
      "yt:Song f3",
      "yt:Song f4",
      "Bloom",
    ]);
    assert.equal(playlistWork().decoded.get(filling), 1);
  });

  test("shows an entry that became a Library song, and one that went back to YT Music", () => {
    shown(other);
    const lucky = addTrack(db, { title: "Song o1", artist: "Radiohead", durationMs: 101_000 });
    linkPlaylistEntries(db, 1, [lucky]);
    assert.deepEqual(shown(other), ["Song o1", "Airbag"]);
    // As signing out does with a missing song's entry: unstamped.
    db.run(sql`UPDATE playlist_items SET track_id = NULL,
      yt_song = ${JSON.stringify(yt("o1", { title: "Back" }))} WHERE track_id = ${lucky}`);
    assert.deepEqual(shown(other), ["yt:Back", "Airbag"]);
  });

  test("another playlist's page reads its own songs", () => {
    shown(filling);
    assert.deepEqual(shown(other), ["yt:Song o1", "Airbag"]);
    assert.deepEqual(shown(filling), ["yt:Song f1"]);
  });
});

describe("selectPlaylistCovers", () => {
  test("finding the fourth cover stops the read even after a long run of repeats", () => {
    const id = newPlaylist("Repeats");
    db.run(sql`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<1024)
      INSERT INTO playlist_items (playlist_id, sync_id, order_key, added_at, changed_at, phone_id, yt_song)
      SELECT ${id}, printf('item%04d', i), 'tied', 0, 0, 'phone',
        json_object('artworkUrl', CASE i WHEN 17 THEN 'b' WHEN 18 THEN 'c' WHEN 81 THEN 'd' ELSE 'a' END)
      FROM n ORDER BY i DESC`);
    const read = () => selectPlaylistCovers(db, id).get(id);
    const { result, visits } = tracePlaylistVisits(db, read);
    assert.deepEqual(result?.thumbPaths, ["a", "b", "c", "d"]);
    assert.ok(visits <= 100, `checked ${visits} entries`);
    const traced = traceQueries(db, read);
    assert.deepEqual(traced.result, result);
    assert.ok(traced.queries.reduce((sum, q) => sum + q.rows, 0) <= 8);
  });

  test("a URL matching a local hash keeps the first tile and leaves room for later covers", () => {
    const id = newPlaylist("Collisions");
    ids.Two = addTrack(db, { title: "Two", album: "Two", artworkHash: "two" });
    ids.Three = addTrack(db, { title: "Three", album: "Three", artworkHash: "three" });
    addToPlaylist(
      db,
      id,
      [
        stream(yt("first", { artworkUrl: "ok" })),
        library("Airbag"),
        library("Two"),
        stream(yt("second", { artworkUrl: "two" })),
        library("Three"),
        stream(yt("third", { artworkUrl: "three" })),
        stream(yt("last")),
      ],
      0,
    );
    assert.deepEqual(selectPlaylistCovers(db, id).get(id), {
      thumbPaths: ["ok", "/covers/two.thumb.jpg", "/covers/three.thumb.jpg", "https://yt/last"],
      artworkPaths: ["ok", "/covers/two.jpg", "/covers/three.jpg", "https://yt/last"],
    });
  });

  test("a third URL and hash pair at the end needs only one walk past the first two pairs", () => {
    const id = newPlaylist("Late collision");
    ids.Two = addTrack(db, { title: "Two", album: "Two", artworkHash: "two" });
    ids.Three = addTrack(db, { title: "Three", album: "Three", artworkHash: "three" });
    addToPlaylist(
      db,
      id,
      [
        stream(yt("first", { artworkUrl: "ok" })),
        library("Airbag"),
        library("Two"),
        stream(yt("second", { artworkUrl: "two" })),
        ...Array.from({ length: 250 }, (_, i) => stream(yt(`s${i}`, { artworkUrl: "ok" }))),
        library("Three"),
        stream(yt("third", { artworkUrl: "three" })),
      ],
      0,
    );
    const read = () => selectPlaylistCovers(db, id).get(id);
    const { result, visits } = tracePlaylistVisits(db, read);
    assert.deepEqual(result?.thumbPaths, ["ok"]);
    assert.ok(visits <= 280, `checked ${visits} entries`);
    assert.ok(traceQueries(db, read).queries.reduce((sum, q) => sum + q.rows, 0) <= 7);
  });

  test("a collision near the top does not scan a long tail after the fourth tile", () => {
    const id = newPlaylist("Early fill");
    ids.Two = addTrack(db, { title: "Two", album: "Two", artworkHash: "two" });
    addToPlaylist(
      db,
      id,
      [
        stream(yt("first", { artworkUrl: "ok" })),
        library("Airbag"),
        library("Two"),
        stream(yt("second", { artworkUrl: "two" })),
        stream(yt("third")),
        stream(yt("fourth")),
        ...Array.from({ length: 100 }, (_, i) => stream(yt(`s${i}`, { artworkUrl: "ok" }))),
      ],
      0,
    );
    const { result, visits } = tracePlaylistVisits(db, () => selectPlaylistCovers(db, id).get(id));
    assert.deepEqual(result?.thumbPaths, [
      "ok",
      "/covers/two.thumb.jpg",
      "https://yt/third",
      "https://yt/fourth",
    ]);
    assert.ok(visits <= 20, `checked ${visits} entries`);
  });

  test("stored URLs that read back as the same text use one tile and bounded transfers", () => {
    const id = newPlaylist("Damaged URLs");
    const stored = [
      "not JSON",
      '{"artworkUrl":42}',
      ...Array.from({ length: 32 }, (_, i) => JSON.stringify({ artworkUrl: `a\0${i}` })),
      ...["b", "c", "d"].map((artworkUrl) => JSON.stringify({ artworkUrl })),
    ];
    db.insert(schema.playlistItems)
      .values(
        stored.map((ytSong, i) => ({
          playlistId: id,
          ytSong,
          orderKey: String(i).padStart(2, "0"),
          addedAt: i,
          changedAt: i,
        })),
      )
      .run();
    const { result, queries } = traceQueries(db, () => selectPlaylistCovers(db, id));
    assert.deepEqual(result.get(id)?.thumbPaths, ["a", "b", "c", "d"]);
    assert.ok(queries.reduce((sum, q) => sum + q.rows, 0) <= 8);
  });

  test("a mosaic's later tiles can come from far down a long playlist", () => {
    const long = newPlaylist("Long");
    const same = Array.from({ length: 300 }, (_, i) =>
      stream(yt(`s${i}`, { artworkUrl: i % 2 === 0 ? "https://yt/same" : null })),
    );
    addToPlaylist(
      db,
      long,
      [...same, library("Airbag"), stream(yt("late")), library("Bloom"), stream(yt("later"))],
      0,
    );
    const expected = {
      thumbPaths: [
        "https://yt/same",
        "/covers/ok.thumb.jpg",
        "https://yt/late",
        "https://yt/later",
      ],
      artworkPaths: ["https://yt/same", "/covers/ok.jpg", "https://yt/late", "https://yt/later"],
    };
    assert.deepEqual(selectPlaylistCovers(db, long).get(long), expected);
    assert.deepEqual(selectPlaylistCovers(db).get(long), expected);
  });
});

describe("migration 0022", () => {
  test("playlists from before it are listed, and their edits show after it", async () => {
    db = await openTestDatabase({ through: "0021_playlist_images" });
    ids.Airbag = addTrack(db, { title: "Airbag", durationMs: 200_000 });
    db.run(sql`INSERT INTO playlists (name, sync_id, created_at, updated_at, changed_at, phone_id)
      VALUES ('Old', 'p1', 0, 0, 0, 'phone')`);
    db.run(sql`INSERT INTO playlist_items (playlist_id, sync_id, track_id, order_key, added_at, changed_at, phone_id)
      VALUES (1, 'e1', ${ids.Airbag}, 'a0', 0, 0, 'phone')`);
    await migrateTestDatabase(db);
    assert.deepEqual(listed(), [["Old", 1, 200_000, undefined]]);
    addToPlaylist(db, 1, [stream(yt("n1"))], 1);
    assert.deepEqual(listed(), [["Old", 2, 300_000, "https://yt/n1"]]);
  });
});

describe("selectPlaylistTotals", () => {
  test("counts exactly the stored songs the playlist's list can read", () => {
    const stored = [
      "not json",
      "[1]",
      "null",
      JSON.stringify({ title: "no id", artists: [], album: null, durationMs: 1, artworkUrl: null }),
      JSON.stringify({ ...yt("x"), videoId: "" }),
      JSON.stringify({ ...yt("x"), title: 7 }),
      JSON.stringify({ ...yt("x"), artists: "Radiohead" }),
      JSON.stringify({ ...yt("x"), artists: ["Radiohead", 2] }),
      JSON.stringify({ ...yt("x"), album: 3 }),
      JSON.stringify({ ...yt("x"), album: undefined }),
      JSON.stringify({ ...yt("x"), artworkUrl: false }),
      JSON.stringify({ ...yt("x"), durationMs: "1" }),
      JSON.stringify({ ...yt("x"), durationMs: undefined }),
      JSON.stringify({ ...yt("ok1"), durationMs: 1_000 }),
      JSON.stringify({ ...yt("ok2"), durationMs: null, album: null, artworkUrl: null }),
      JSON.stringify({ ...yt("ok3"), durationMs: 2.5, artists: [], albumId: 4, explicit: "yes" }),
      JSON.stringify({
        videoId: "ok4",
        title: "",
        artists: [],
        album: null,
        durationMs: 1_000,
        artworkUrl: null,
      }),
    ];
    const playlist = newPlaylist("Odd");
    stored.forEach((ytSong, i) => {
      db.insert(schema.playlistItems)
        .values({ playlistId: playlist, ytSong, orderKey: `a${i}`, addedAt: 0, changedAt: 0 })
        .run();
    });
    const readable = selectPlaylistEntries(db, playlist);
    assert.equal(readable.length, 4);
    assert.deepEqual(selectPlaylistTotals(db, playlist).get(playlist), {
      trackCount: 4,
      durationMs: 2_002.5,
      unavailableCount: 0,
      unknownLengthCount: 1,
    });
  });
});

test("batch mosaics keep playlist order and look beyond repeated covers after a Library edit", () => {
  const entries = Array.from({ length: 20 }, (_, i) =>
    stream(yt(String(i), { artworkUrl: i < 17 ? "same" : "tile-" + i })),
  );
  for (let i = 0; i < 5; i++) {
    createPlaylist(db, "Long " + i, [library("Airbag"), ...entries], 20);
  }
  selectPlaylists(db);
  db.run(sql`UPDATE tracks SET duration_ms = duration_ms + 1`);
  const covers = selectPlaylistCovers(db);
  const totals = selectPlaylistTotals(db);
  for (const row of selectPlaylists(db)) {
    assert.deepEqual(row.thumbPaths, covers.get(row.id)?.thumbPaths);
    assert.equal(row.durationMs, totals.get(row.id)?.durationMs);
  }
});
