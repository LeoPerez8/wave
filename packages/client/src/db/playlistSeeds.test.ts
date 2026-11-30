/// <reference types="node" />
/**
 * Home's Magic Queue row's playlist side (Core's `MagicQueuePool`): the pool
 * of video ids, which of a few are in it, and a draw from it, asked of SQL
 * (#1583).
 */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import type { YtAlbumSong } from "@wave/core";
import { eq, sql } from "drizzle-orm";

import {
  createPlaylist,
  deletePlaylist,
  removePlaylistItems,
  selectPlaylistEntryVideoIds,
  selectPlaylistEntryVideoIdsPage,
  selectPlaylistSeedDraw,
  selectPlaylistSeedsAmong,
} from "./playlists.ts";
import * as schema from "./schema.ts";
import { addTrack, openTestDatabase, traceQueries, type TestDatabase } from "./testDatabase.ts";

let db: TestDatabase;

beforeEach(async () => {
  db = await openTestDatabase();
});

const yt = (videoId: string): YtAlbumSong => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["Massive Attack"],
  album: null,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});

/** Every page of the paged read, each video once: the pool as the app read it before #1583. */
const pagedPool = (): string[] => {
  const videos = new Set<string>();
  let after: number | null = 0;
  while (after !== null) {
    const page = selectPlaylistEntryVideoIdsPage(db, after);
    for (const video of page.videos) videos.add(video);
    after = page.next;
  }
  return [...videos];
};

/** Playlists with stream, Library, unsearched, removed and deleted entries, and a video with a file. */
const seedPool = (): void => {
  const file = addTrack(db, { title: "Downloaded" });
  db.run(sql`UPDATE tracks SET video_id = 'has-file' WHERE id = ${file}`);
  const noFile = addTrack(db, { title: "No file" });
  db.run(sql`UPDATE tracks SET video_id = 'no-file', path = NULL WHERE id = ${noFile}`);
  createPlaylist(
    db,
    "Mine",
    [
      { source: "stream", song: yt("a") },
      { source: "stream", song: yt("b") },
      { source: "stream", song: yt("has-file") },
      { source: "stream", song: yt("no-file") },
      { source: "library", trackId: file },
      {
        source: "unsearched",
        song: {
          title: "Glory Box",
          artists: ["Portishead"],
          album: null,
          durationMs: null,
          artworkUrl: null,
        },
      },
    ],
    1_000,
  );
  createPlaylist(
    db,
    "Again",
    [
      { source: "stream", song: yt("a") },
      { source: "stream", song: yt("c") },
    ],
    2_000,
  );
  const gone = createPlaylist(db, "Gone", [{ source: "stream", song: yt("gone") }], 3_000);
  deletePlaylist(db, gone.playlistId, 3_500);
  const removed = createPlaylist(db, "Removed", [{ source: "stream", song: yt("removed") }], 4_000);
  const [item] = db
    .select({ id: schema.playlistItems.id })
    .from(schema.playlistItems)
    .where(eq(schema.playlistItems.playlistId, removed.playlistId))
    .all();
  removePlaylistItems(db, removed.playlistId, [item!.id], 4_500);
};

describe("Home's playlist seed pool", () => {
  test("is the paged read's videos, each once", () => {
    seedPool();
    assert.deepEqual(selectPlaylistEntryVideoIds(db).toSorted(), pagedPool().toSorted());
    assert.deepEqual(selectPlaylistEntryVideoIds(db).toSorted(), ["a", "b", "c", "no-file"]);
  });

  test("reads each video once in one statement, from the playlists' video index", () => {
    createPlaylist(
      db,
      "Long",
      Array.from({ length: 300 }, (_, i) => ({
        source: "stream" as const,
        song: yt(`v${i % 100}`),
      })),
      1_000,
    );
    const traced = traceQueries(db, () => selectPlaylistEntryVideoIds(db));
    assert.equal(traced.result.length, 100);
    assert.equal(traced.queries.length, 1);
    assert.equal(traced.queries[0]!.rows, 100);
    const plan = traced.queries[0]!.plan.join(" | ");
    assert.match(plan, /playlist_items USING (COVERING )?INDEX playlist_items_video_idx/, plan);
    // Each video once in the index's order: no sort.
    assert.match(
      plan,
      /SCAN playlist_items USING (COVERING )?INDEX playlist_items_video_idx/,
      plan,
    );
    assert.doesNotMatch(plan, /TEMP B-TREE/, plan);
  });
});

describe("Which of a few videos are in the playlist seed pool", () => {
  test("are the asked videos the pool holds, each once", () => {
    seedPool();
    assert.deepEqual(
      selectPlaylistSeedsAmong(db, [
        "a",
        "a",
        "has-file",
        "gone",
        "removed",
        "no-file",
        "x",
      ]).toSorted(),
      ["a", "no-file"],
    );
    assert.deepEqual(selectPlaylistSeedsAmong(db, []), []);
  });

  test("one statement, its rows the hits, from the video index", () => {
    seedPool();
    const traced = traceQueries(db, () => selectPlaylistSeedsAmong(db, ["a", "c", "x"]));
    assert.equal(traced.queries.length, 1);
    assert.equal(traced.queries[0]!.rows, 2);
    const plan = traced.queries[0]!.plan.join(" | ");
    assert.match(plan, /playlist_items USING (COVERING )?INDEX playlist_items_video_idx/, plan);
    assert.doesNotMatch(plan, /SCAN playlist_items\b/, plan);
  });
});

describe("A draw of playlist seeds", () => {
  test("gives up to the count asked, from the pool less what's left out, with how many that is", () => {
    seedPool();
    const draw = selectPlaylistSeedDraw(db, 2, ["b"]);
    assert.equal(draw.size, 3);
    assert.equal(draw.videoIds.length, 2);
    assert.equal(new Set(draw.videoIds).size, 2);
    for (const video of draw.videoIds) assert.ok(["a", "c", "no-file"].includes(video), video);
    const all = selectPlaylistSeedDraw(db, 10, []);
    assert.equal(all.size, 4);
    assert.deepEqual(all.videoIds.toSorted(), ["a", "b", "c", "no-file"]);
    assert.deepEqual(selectPlaylistSeedDraw(db, 0, []), { size: 4, videoIds: [] });
    assert.deepEqual(selectPlaylistSeedDraw(db, 3, ["a", "b", "c", "no-file"]), {
      size: 0,
      videoIds: [],
    });
  });

  test("draws every video of the pool about as often", () => {
    createPlaylist(
      db,
      "Ten",
      Array.from({ length: 10 }, (_, i) => ({ source: "stream" as const, song: yt(`v${i}`) })),
      1_000,
    );
    const counts = new Map<string, number>();
    for (let run = 0; run < 400; run++)
      for (const video of selectPlaylistSeedDraw(db, 3, []).videoIds)
        counts.set(video, (counts.get(video) ?? 0) + 1);
    assert.equal(counts.size, 10);
    // 120 expected each; a fair draw stays well inside these bounds.
    for (const [video, count] of counts) assert.ok(count > 60 && count < 180, `${video}: ${count}`);
  });

  test("returns only the drawn rows, in one statement from the video index", () => {
    createPlaylist(
      db,
      "Long",
      Array.from({ length: 500 }, (_, i) => ({ source: "stream" as const, song: yt(`v${i}`) })),
      1_000,
    );
    const traced = traceQueries(db, () => selectPlaylistSeedDraw(db, 27, ["v1"]));
    assert.equal(traced.result.size, 499);
    assert.equal(traced.queries.length, 1);
    assert.equal(traced.queries[0]!.rows, 27);
    const plan = traced.queries[0]!.plan.join(" | ");
    assert.match(plan, /playlist_items USING (COVERING )?INDEX playlist_items_video_idx/, plan);
  });
});
