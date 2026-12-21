/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { findLyricMatch, lyricsIndexText, normalizeTrack, type Lyrics } from "@wave/core";
import { desc, eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { creditSplits } from "@wave/client/db/credits";
import {
  keepLyricsSearchText,
  selectLyricsCandidates,
  selectLyricsSearchChange,
  selectLyricsSearchText,
  selectLyricsIndexPage,
  selectLyricsIndexTarget,
  selectStaleLyricsIndexPage,
} from "@wave/client/db/lyricsSearchIndex";
import {
  indexSavedLyrics,
  keepSavedLyrics,
  selectSavedLyricsCandidates,
  selectSavedLyricsSearchIndexPage,
} from "@wave/client/db/savedLyrics";
import { saveBatch } from "@wave/client/db/save";
import * as schema from "@wave/client/db/schema";
import { openTestDatabase, type TestDatabase } from "@wave/client/testing";
import type { IndexedTrack } from "@wave/client";
import { createLyricsSearchIndexer, type LyricsIndexStore } from "./lyricsSearchIndexer.ts";

let db: TestDatabase;
let reads: string[];
let changes: number;
let lyricsOnDisk: Map<string, Lyrics>;
let changeReads: number[];
let writes: { id: number; change: string | undefined }[];

const store = (): LyricsIndexStore => ({
  lyricsIndexTarget: (id) => Effect.sync(() => selectLyricsIndexTarget(db, id)),
  lyricsIndexPage: (after, limit) => Effect.sync(() => selectLyricsIndexPage(db, after, limit)),
  staleLyricsIndexPage: (after, limit) =>
    Effect.sync(() => selectStaleLyricsIndexPage(db, after, limit)),
  lyricsSearchChange: (id, lyrics) =>
    Effect.sync(() => {
      changeReads.push(id);
      return selectLyricsSearchChange(db, id, lyrics);
    }),
  keepLyricsSearchText: (id, lyrics, change) =>
    Effect.sync(() => {
      writes.push({ id, change });
      keepLyricsSearchText(db, id, lyrics, change);
    }),
  savedLyricsSearchIndexPage: (after, limit) =>
    Effect.sync(() => selectSavedLyricsSearchIndexPage(db, after, limit)),
  indexSavedLyricsSearchText: (candidate) => Effect.sync(() => indexSavedLyrics(db, candidate)),
});

const indexer = (freeTurn: (name: string) => Promise<void> = async () => {}) =>
  createLyricsSearchIndexer({
    withStore: (run) => Effect.runPromise(run(store())),
    readLyrics: async (path) => {
      reads.push(path);
      return lyricsOnDisk.get(path) ?? { kind: "none" };
    },
    changed: () => {
      changes++;
    },
    freeTurn,
  });

const saveTrack = (title: string): number => {
  const track: IndexedTrack = {
    ...normalizeTrack({
      path: `/Music/${title}.mp3`,
      title,
      artist: "Artist",
      album: "Album",
      durationMs: 200_000,
    }),
    sizeBytes: 1_000,
    modifiedAt: 1,
    sampleRate: null,
    bitrateKbps: null,
    artworkHash: null,
    hasLyrics: true,
    explicit: "unknown",
    videoId: null,
  };
  saveBatch(db, creditSplits(), [track], [], [], 1_000);
  return db
    .select({ id: schema.tracks.id })
    .from(schema.tracks)
    .orderBy(desc(schema.tracks.id))
    .get()!.id;
};

beforeEach(async () => {
  db = await openTestDatabase();
  reads = [];
  changes = 0;
  lyricsOnDisk = new Map();
  changeReads = [];
  writes = [];
});

describe("lyrics Search indexer", () => {
  test("a stop after the disk read defers the atomic word replacement to the next fill", async () => {
    const id = saveTrack("Interrupted");
    lyricsOnDisk.set("/Music/Interrupted.mp3", { kind: "unsynced", lines: ["keep the phrase"] });
    const run = indexer(async () => {
      if (reads.length > 0) run.stop();
    });
    await run.fill();
    assert.equal(selectLyricsSearchText(db, id), null);
    await indexer().fill();
    assert.equal(selectLyricsSearchText(db, id), "keep the phrase");
    assert.equal(selectLyricsCandidates(db, "the phrase").length, 1);
  });
  test("synced lyrics are indexed with their times, so a found line knows when it is sung", async () => {
    const id = saveTrack("Synced");
    lyricsOnDisk.set("/Music/Synced.mp3", {
      kind: "synced",
      lines: [
        { timeMs: 12_400, text: "Oh, a tarde cai" },
        { timeMs: 102_150, text: "Que amar é um deserto" },
      ],
    });

    await indexer().fill();

    const [candidate] = selectLyricsCandidates(db, "amar e um deserto");
    assert.equal(candidate?.trackId, id);
    assert.equal(findLyricMatch(candidate!.lyrics, "amar e um deserto")?.timeMs, 102_150);
  });

  test("songs indexed before lyrics kept their times are read once more, found all along", async () => {
    const id = saveTrack("Old");
    keepLyricsSearchText(db, id, "Oh, a tarde cai");
    keepSavedLyrics(db, "saved-video", {
      kind: "found",
      lyrics: { synced: true, text: "[00:05.00]Saved refrain" },
    });
    db.run(sql`UPDATE lyrics_search_index SET version = 0`);
    db.run(sql`UPDATE saved_lyrics_search_index SET version = 0`);
    lyricsOnDisk.set("/Music/Old.mp3", {
      kind: "synced",
      lines: [{ timeMs: 12_400, text: "Oh, a tarde cai" }],
    });
    const turns: string[] = [];
    const found: number[] = [];
    const run = indexer(async (name) => {
      turns.push(name);
      found.push(selectLyricsCandidates(db, "tarde cai").length);
    });

    await run.fill();
    await run.fill();

    assert.deepEqual(reads, ["/Music/Old.mp3"]);
    assert.ok(found.every((count) => count === 1));
    assert.ok(turns.includes("lyrics search index: songs"));
    assert.ok(turns.includes("lyrics search index: saved lyrics"));
    const [candidate] = selectLyricsCandidates(db, "tarde cai");
    assert.equal(findLyricMatch(candidate!.lyrics, "tarde cai")?.timeMs, 12_400);
    assert.equal(selectSavedLyricsCandidates(db, "saved refrain")[0]?.videoId, "saved-video");
    // The words stayed: the write was told so by a read made before its turn (#2467).
    assert.deepEqual(changeReads, [id]);
    assert.deepEqual(writes, [{ id, change: "text" }]);
  });

  test("a file whose lyrics are indexed as they are takes no write turn and tells Search nothing", async () => {
    const id = saveTrack("Same");
    const lyrics: Lyrics = { kind: "synced", lines: [{ timeMs: 1_000, text: "Same words" }] };
    keepLyricsSearchText(db, id, lyricsIndexText(lyrics));
    lyricsOnDisk.set("/Music/Same.mp3", lyrics);
    const turns: string[] = [];
    const run = indexer(async (name) => {
      turns.push(name);
    });

    await run.tracksChanged([id]);

    assert.deepEqual(reads, ["/Music/Same.mp3"]);
    assert.deepEqual(writes, []);
    assert.ok(!turns.includes("lyrics search index: write"));
    assert.equal(changes, 0);
  });

  test("a file whose lyrics read as empty is read once, not on every Library change", async () => {
    saveTrack("Blank");
    const run = indexer();

    await run.fill();
    await run.tracksChanged();
    await run.tracksChanged();

    assert.deepEqual(reads, ["/Music/Blank.mp3"]);
  });

  test("a rescanned file is read again", async () => {
    const id = saveTrack("Blank");
    const run = indexer();
    await run.fill();
    lyricsOnDisk.set("/Music/Blank.mp3", { kind: "unsynced", lines: ["words at last"] });

    await run.tracksChanged([id]);

    assert.equal(selectLyricsCandidates(db, "at last")[0]?.trackId, id);
  });

  test("a song that lost its file leaves Search and tells it so", async () => {
    const id = saveTrack("Gone");
    lyricsOnDisk.set("/Music/Gone.mp3", { kind: "unsynced", lines: ["gone phrase"] });
    const run = indexer();
    await run.fill();
    db.update(schema.tracks).set({ path: null }).where(eq(schema.tracks.id, id)).run();
    changes = 0;

    await run.tracksChanged([id]);

    assert.deepEqual(selectLyricsCandidates(db, "gone phrase"), []);
    assert.equal(changes, 1);
  });
});
