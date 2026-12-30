/// <reference types="node" />
import { EMPTY_SYNC_TABLES, normalizeTrack, type SyncPlayRow } from "@wave/core";
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import type { IndexedTrack } from "../types.ts";
import { saveImportedPlays } from "./blackPlayer.ts";
import { creditSplits } from "./credits.ts";
import { saveBatch } from "./save.ts";
import * as schema from "./schema.ts";
import { applyPulledPage } from "./syncRows.ts";
import {
  addTrack,
  openTestDatabase,
  traceQueries,
  traceTransactions,
  type TestDatabase,
} from "./testDatabase.ts";

let db: TestDatabase;

beforeEach(async () => {
  db = await openTestDatabase();
});

const file = (n: number): IndexedTrack => ({
  ...normalizeTrack({
    path: `/Music/Album ${n % 7}/Song ${n}.m4a`,
    title: `Song ${n}`,
    artist: `Artist ${n % 5}`,
    album: `Album ${n % 7}`,
    durationMs: 200_000,
  }),
  sizeBytes: 1_000,
  modifiedAt: 0,
  sampleRate: null,
  bitrateKbps: null,
  artworkHash: null,
  hasLyrics: false,
  explicit: "unknown",
  videoId: null,
});

/** The Library's tracks by recording key, as a pull turns the account's songs into them. */
const trackIds = (): Map<string, number> =>
  new Map(
    db
      .select({ key: schema.tracks.recordingKey, id: schema.tracks.id })
      .from(schema.tracks)
      .all()
      .flatMap((row) => (row.key === null ? [] : [[row.key, row.id] as const])),
  );

const pulledPlay = (id: string, songId: string, startedAt: number): SyncPlayRow => ({
  id,
  songId,
  startedAt,
  listenedMs: 200_000,
  durationMs: 200_000,
  endReason: "completed",
  counted: true,
  contextType: null,
  contextId: null,
  source: "phone",
  importedFrom: null,
});

describe("Grouped writes run in one transaction each", () => {
  test("a scan's save slice", () => {
    const slice = Array.from({ length: 100 }, (_, n) => file(n));

    const traced = traceTransactions(db, () =>
      saveBatch(db, creditSplits(), slice, [], [], 1_000, { linkEntries: false }),
    );

    assert.equal(traced.result.trackIds.length, 100);
    assert.equal(traced.transactions, 1);
    assert.deepEqual(traced.writesOutside, []);
  });

  test("imported plays", () => {
    const songs = Array.from({ length: 10 }, (_, n) => addTrack(db, { title: `Song ${n}` }));
    const plays = Array.from({ length: 500 }, (_, n) => ({
      trackId: songs[n % songs.length]!,
      startedAt: 1_000 + n,
    }));

    const traced = traceTransactions(db, () => saveImportedPlays(db, plays));

    assert.equal(traced.transactions, 1);
    assert.deepEqual(traced.writesOutside, []);
  });

  test("a pulled page", () => {
    for (let n = 0; n < 10; n++) addTrack(db, { title: `Song ${n}` });
    const keys = [...trackIds().keys()];
    const plays = Array.from({ length: 300 }, (_, n) =>
      pulledPlay(`play-${n}`, keys[n % keys.length]!, 1_000 + n),
    );

    const traced = traceTransactions(db, () =>
      applyPulledPage(db, { ...EMPTY_SYNC_TABLES, plays, cursor: "c", more: false }, trackIds(), 0),
    );

    assert.ok(traced.result.plays);
    assert.equal(traced.transactions, 1);
    assert.deepEqual(traced.writesOutside, []);
  });
});

const withSnapshot = (n: number): SyncPlayRow => ({
  ...pulledPlay("play-" + n, "song", 1000 + n),
  snapshot: { title: "Song", artist: "Artist", album: "Album", artworkPath: null, thumbPath: null },
});

test("large pulls bound each play insert and keep a small tail on the individual path", () => {
  const plays = Array.from({ length: 54 }, (_, n) => withSnapshot(n));
  const { queries } = traceQueries(db, () =>
    applyPulledPage(db, { ...EMPTY_SYNC_TABLES, plays, cursor: "c", more: false }, new Map(), 0),
  );
  assert.equal(queries.filter((q) => /insert into "play_events"/i.test(q.sql)).length, 6);
  assert.deepEqual(
    db
      .select()
      .from(schema.playEvents)
      .orderBy(schema.playEvents.id)
      .all()
      .map((row) => row.syncId),
    plays.map((row) => row.id),
  );
});
test("a mixed pull matches individual plays, including waiting rows, car corrections and removals", async () => {
  const read = async (individual: boolean) => {
    const library = await openTestDatabase();
    library
      .insert(schema.playlists)
      .values({ syncId: "list", name: "List", createdAt: 0, updatedAt: 0, changedAt: 0 })
      .run();
    library
      .insert(schema.playRemovals)
      .values({ playId: "play-5", changedAt: 1, deleted: false })
      .run();
    const apply = (plays: SyncPlayRow[]) =>
      applyPulledPage(
        library,
        { ...EMPTY_SYNC_TABLES, plays, cursor: "c", more: false },
        new Map(),
        0,
      ).plays;
    apply([withSnapshot(1), withSnapshot(2), pulledPlay("play-3", "song", 1003)]);
    const rows: SyncPlayRow[] = [
      withSnapshot(3),
      {
        ...withSnapshot(4),
        contextType: "playlist",
        contextId: "555",
        contextPlaylistId: "list",
        videoId: "video",
      },
      { ...withSnapshot(1), source: "auto", listenedMs: 1 },
      withSnapshot(5),
      pulledPlay("waiting", "missing", 2000),
      withSnapshot(2),
      { ...withSnapshot(6), videoId: "another" },
    ];
    const changed = individual ? rows.map((row) => apply([row])).some(Boolean) : apply(rows);
    const replay = apply(rows);
    return {
      changed,
      replay,
      events: library.select().from(schema.playEvents).orderBy(schema.playEvents.id).all(),
      waiting: library.select().from(schema.syncPending).all(),
    };
  };
  assert.deepEqual(await read(false), await read(true));
});
