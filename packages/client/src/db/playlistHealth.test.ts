/**
 * #2482: the Playlists section's read of every live entry, and the writes behind its buttons:
 * the mark that a video is gone, Search Again and Find, each stamped so it syncs.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import {
  finishSteps,
  joinPlaylistHealth,
  markedVideoGone,
  onlineOnlyPlaylists,
  playlistHealth,
  playlistHealthEntry,
  readPlaylistEntrySong,
  type YtAlbumSong,
} from "@wave/core";
import { eq, sql } from "drizzle-orm";

import {
  markEntriesVideoGone,
  playlistHealthSteps,
  replaceGoneEntry,
  searchEntriesAgain,
  selectPlaylistCountMarks,
  selectPlaylistHealthRows,
  selectPlaylistsHolding,
  unmarkEntriesVideoGone,
} from "./playlistHealth.ts";
import { createPlaylist, deletePlaylist, removePlaylistItems } from "./playlists.ts";
import * as schema from "./schema.ts";
import { addTrack, openTestDatabase, traceQueries, type TestDatabase } from "./testDatabase.ts";

const yt = (videoId: string, fields: Partial<YtAlbumSong> = {}): YtAlbumSong => ({
  videoId,
  title: "Like A Villain",
  artists: ["Bad Omens"],
  album: "The Death Of Peace Of Mind",
  albumId: null,
  durationMs: 250_000,
  artworkUrl: null,
  explicit: false,
  videoType: "MUSIC_VIDEO_TYPE_ATV",
  ...fields,
});
const notFound = {
  title: "Lost",
  artists: ["Nobody"],
  album: null,
  durationMs: 180_000,
  artworkUrl: "cover",
  reason: "notFound" as const,
};

let db: TestDatabase;
beforeEach(async () => {
  db = await openTestDatabase();
});

const entry = (itemId: number) =>
  db.select().from(schema.playlistItems).where(eq(schema.playlistItems.id, itemId)).get()!;

const itemIds = (playlistId: number): number[] =>
  db
    .select({ id: schema.playlistItems.id })
    .from(schema.playlistItems)
    .where(eq(schema.playlistItems.playlistId, playlistId))
    .all()
    .map((row) => row.id);

/** Every live playlist's rows. */
const everyRow = () =>
  selectPlaylistHealthRows(
    db,
    selectPlaylistCountMarks(db).map((mark) => mark.id),
  );

describe("selectPlaylistHealthRows", () => {
  test("reads every live entry of every live playlist, Library tracks with their title", () => {
    const track = addTrack(db, { title: "Aerials", artist: "System Of A Down" });
    const { playlistId } = createPlaylist(
      db,
      "Mix",
      [
        { source: "library", trackId: track },
        { source: "stream", song: yt("a") },
        { source: "unavailable", song: notFound },
      ],
      1,
    );
    const removed = createPlaylist(db, "Removed", [{ source: "stream", song: yt("b") }], 1);
    removePlaylistItems(db, removed.playlistId, itemIds(removed.playlistId), 2);
    const gone = createPlaylist(db, "Gone", [{ source: "stream", song: yt("c") }], 1);
    deletePlaylist(db, gone.playlistId, 2);
    const rows = everyRow();
    assert.deepEqual(
      rows.map((row) => row.id),
      itemIds(playlistId),
    );
    assert.equal(rows[0]?.title, "Aerials");
    assert.equal(rows[0]?.playlistName, "Mix");
    const health = playlistHealth(rows.flatMap((row) => playlistHealthEntry(row) ?? []));
    assert.deepEqual(health.ids.notFound, [itemIds(playlistId)[2]]);
    assert.deepEqual(health.ids.onlineOnly, [itemIds(playlistId)[1]]);
  });
});

describe("a video YouTube says is gone", () => {
  test("marks every live entry holding it, stamped to sync, once", () => {
    const one = createPlaylist(db, "One", [{ source: "stream", song: yt("gone") }], 1);
    const two = createPlaylist(
      db,
      "Two",
      [
        { source: "stream", song: yt("gone") },
        { source: "stream", song: yt("fine", { title: "Other" }) },
      ],
      1,
    );
    const written = markEntriesVideoGone(db, "gone", 10);
    assert.equal(written.changed, 2);
    assert.deepEqual(new Set(written.playlistIds), new Set([one.playlistId, two.playlistId]));
    const [first] = itemIds(one.playlistId);
    const [second, fine] = itemIds(two.playlistId);
    assert.equal(markedVideoGone(entry(first!).ytSong), true);
    assert.equal(markedVideoGone(entry(second!).ytSong), true);
    assert.equal(markedVideoGone(entry(fine!).ytSong), false);
    assert.equal(entry(first!).pushed, false);
    assert.equal(entry(first!).changedAt >= 10, true);
    assert.equal(markEntriesVideoGone(db, "gone", 11).changed, 0);
    const health = playlistHealth(everyRow().flatMap((row) => playlistHealthEntry(row) ?? []));
    assert.deepEqual(health.ids.unavailable, [first, second]);
  });

  test("loses the mark when it plays after all", () => {
    const { playlistId } = createPlaylist(db, "One", [{ source: "stream", song: yt("v") }], 1);
    const [id] = itemIds(playlistId);
    const stored = entry(id!).ytSong;
    markEntriesVideoGone(db, "v", 10);
    assert.equal(unmarkEntriesVideoGone(db, "v", 11).changed, 1);
    assert.deepEqual(JSON.parse(entry(id!).ytSong!), JSON.parse(stored!));
  });

  test("Find puts another version in the entry's place, which clears the mark", () => {
    const { playlistId } = createPlaylist(db, "One", [{ source: "stream", song: yt("v") }], 1);
    const [id] = itemIds(playlistId);
    markEntriesVideoGone(db, "v", 10);
    const from = entry(id!).ytSong!;
    const other = yt("w", { durationMs: 251_000 });
    assert.deepEqual(replaceGoneEntry(db, id!, from, other, 20), {
      changed: 1,
      playlistIds: [playlistId],
    });
    const now = entry(id!);
    assert.equal(markedVideoGone(now.ytSong), false);
    const stored = readPlaylistEntrySong(now.ytSong!);
    assert.equal(stored?.source === "stream" ? stored.song.videoId : null, "w");
    assert.equal(now.deleted, false);
    // Changed since it was read: nothing happens.
    assert.equal(replaceGoneEntry(db, id!, from, other, 30).changed, 0);
  });

  test("Find removes the entry when its playlist holds that version already", () => {
    const { playlistId } = createPlaylist(
      db,
      "One",
      [
        { source: "stream", song: yt("v") },
        { source: "stream", song: yt("w", { title: "Kept" }) },
      ],
      1,
    );
    const [id, kept] = itemIds(playlistId);
    markEntriesVideoGone(db, "v", 10);
    replaceGoneEntry(db, id!, entry(id!).ytSong!, yt("w"), 20);
    assert.equal(entry(id!).deleted, true);
    assert.equal(entry(kept!).deleted, false);
  });
});

describe("Search Again", () => {
  test("makes the entries not found unsearched again, for the background fill", () => {
    const { playlistId } = createPlaylist(
      db,
      "One",
      [
        { source: "unavailable", song: notFound },
        { source: "unavailable", song: { ...notFound, title: "Local", reason: "localFile" } },
        { source: "stream", song: yt("v") },
      ],
      1,
    );
    const ids = itemIds(playlistId);
    const written = searchEntriesAgain(db, ids, 10);
    assert.deepEqual(written, { changed: 1, playlistIds: [playlistId] });
    const { reason: _reason, ...listed } = notFound;
    assert.deepEqual(readPlaylistEntrySong(entry(ids[0]!).ytSong!), {
      source: "unsearched",
      song: listed,
    });
    assert.equal(readPlaylistEntrySong(entry(ids[1]!).ytSong!)?.source, "unavailable");
    assert.equal(entry(ids[0]!).pushed, false);
  });
});

describe("counting by playlist (#2701)", () => {
  /** What the section counted before #2701: every live entry of every live playlist, in one go. */
  const countEvery = () => {
    const rows = db.all<Parameters<typeof playlistHealthEntry>[0]>(sql`
      SELECT i.id AS "id", i.playlist_id AS "playlistId", i.track_id AS "trackId",
        i.yt_song AS "ytSong", t.title AS "title", t.artist_credit AS "artist",
        t.duration_ms AS "durationMs"
      FROM playlist_items i JOIN playlists p ON p.id = i.playlist_id
        LEFT JOIN tracks t ON t.id = i.track_id
      WHERE NOT i.deleted AND NOT p.deleted AND i.removed_at IS NULL
      ORDER BY i.playlist_id, i.order_key, i.sync_id`);
    const items = rows.flatMap((row) => playlistHealthEntry(row) ?? []);
    const health = playlistHealth(items);
    return { health, onlineOnly: onlineOnlyPlaylists(items, health.ids.onlineOnly) };
  };

  test("the parts joined are the whole count, on random playlists", () => {
    let state = 7;
    const random = (below: number) => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      return Math.floor((state / 2 ** 32) * below);
    };
    const tracks = ["Aerials", "Toxicity", "Chop Suey!"].map((title) => addTrack(db, { title }));
    for (let p = 0; p < 12; p++) {
      const { playlistId } = createPlaylist(
        db,
        `P${p}`,
        Array.from({ length: random(20) }, (_, i) => {
          const kind = random(4);
          if (kind === 0) return { source: "library" as const, trackId: tracks[random(3)]! };
          if (kind === 1) return { source: "unavailable" as const, song: notFound };
          return { source: "stream" as const, song: yt(`v${p}-${i}`) };
        }),
        1,
      );
      // Repeats and gone videos, which adding a song never makes; a stored song nobody can read.
      for (const id of itemIds(playlistId)) {
        const { ytSong } = entry(id);
        if (ytSong === null) continue;
        const kind = random(6);
        const next =
          kind === 0 || kind === 3
            ? JSON.stringify(yt("same"))
            : kind === 1 && ytSong.includes("videoId")
              ? JSON.stringify({ ...JSON.parse(ytSong), videoGone: 5 })
              : kind === 2
                ? "not json"
                : ytSong;
        db.update(schema.playlistItems)
          .set({ ytSong: next })
          .where(eq(schema.playlistItems.id, id))
          .run();
      }
      if (random(5) === 0) deletePlaylist(db, playlistId, 2);
    }
    const parts = finishSteps(playlistHealthSteps(everyRow()));
    const every = countEvery();
    assert.ok(every.health.repeated.length > 0 && every.health.ids.unavailable.length > 0);
    assert.deepEqual(joinPlaylistHealth(parts.map((part) => part.health)), every.health);
    assert.deepEqual(
      parts.flatMap((part) => part.onlineOnly),
      every.onlineOnly,
    );
  });

  test("one playlist's count reads its own entries alone, decoding one a step", () => {
    const songs = (name: string, count: number) =>
      Array.from({ length: count }, (_, i) => ({
        source: "stream" as const,
        song: yt(`${name}${i}`),
      }));
    createPlaylist(db, "Big", songs("b", 300), 1);
    const small = createPlaylist(db, "Small", songs("s", 4), 1);
    const { result: rows, queries } = traceQueries(db, () =>
      selectPlaylistHealthRows(db, [small.playlistId]),
    );
    assert.equal(rows.length, 4);
    assert.equal(
      queries.reduce((sum, query) => sum + query.rows, 0),
      4,
    );
    assert.ok(
      !queries.some((query) => query.plan.some((step) => /^SCAN (playlist_items|i)\b/u.test(step))),
    );
    const steps = playlistHealthSteps(rows);
    let yields = 0;
    while (steps.next().done !== true) yields++;
    assert.equal(yields, 4);
  });

  test("a playlist's mark moves with its entries and its name, and no other's does", () => {
    const one = createPlaylist(db, "One", [{ source: "stream", song: yt("a") }], 1).playlistId;
    const two = createPlaylist(db, "Two", [{ source: "stream", song: yt("b") }], 1).playlistId;
    const mark = (id: number) => selectPlaylistCountMarks(db).find((row) => row.id === id);
    const before = { one: mark(one), two: mark(two) };
    markEntriesVideoGone(db, "a", 10);
    assert.notDeepEqual(mark(one), before.one);
    assert.deepEqual(mark(two), before.two);
    deletePlaylist(db, two, 11);
    assert.equal(mark(two), undefined);
  });

  test("finds the marked entries, and the playlists holding a song", () => {
    const track = addTrack(db, { title: "Aerials" });
    const other = addTrack(db, { title: "Toxicity" });
    const one = createPlaylist(
      db,
      "One",
      [
        { source: "library", trackId: track },
        { source: "stream", song: yt("a") },
      ],
      1,
    ).playlistId;
    const two = createPlaylist(
      db,
      "Two",
      [
        { source: "stream", song: yt("a") },
        { source: "stream", song: yt("b") },
      ],
      1,
    ).playlistId;
    markEntriesVideoGone(db, "a", 10);
    const marked = selectPlaylistHealthRows(db, [one, two], { marked: true });
    assert.deepEqual(
      marked.map((row) => [row.playlistId, markedVideoGone(row.ytSong)]),
      [
        [one, true],
        [two, true],
      ],
    );
    assert.deepEqual(selectPlaylistsHolding(db, [track]), [one]);
    assert.deepEqual(selectPlaylistsHolding(db, [other]), []);
    assert.deepEqual(selectPlaylistsHolding(db, null), [one]);
  });
});
