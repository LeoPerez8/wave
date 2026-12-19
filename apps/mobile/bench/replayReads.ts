/**
 * Home's large Library reads replayed off the JS thread (#1348, #1435, #1452), at the
 * reference phone's row counts: 26,730 playlist entries and 20,538 known videos. For
 * each read: the JS it holds and its passes the first time it runs, the next time it
 * runs, and when a mix build asks for it three times at once. Also the longest step
 * (a pass, or a step of mapping rows), which the app names "Library read replay". The first
 * playlist is the phone's Archive: 3,858 of the entries, opened whole.
 *
 * Desktop numbers: Node with sql.js (SQLite compiled to WebAssembly), not the phone's
 * SQLite or Hermes. SQLite's own time isn't counted: it runs off the JS thread on the
 * phone. Run from the repo root:
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON apps/mobile/bench/replayReads.ts [--quick]
 */
import { finishSteps, writePlaylistYtSong } from "@wave/core";
import assert from "node:assert/strict";

import type { LibraryDatabase } from "@wave/client/db/database";
import { mixPlaylisted } from "@wave/client/db/mixInputs";
import { knownVideoRows } from "@wave/client/db/mixKnown";
import * as offThread from "@wave/client/db/offThreadReads";
import { playlistEntryVideoIdRows, readPlaylistOpening } from "@wave/client/db/playlists";
import * as schema from "@wave/client/db/schema";
import { uniqueVideosSteps } from "@wave/client/db/videoPages";
import { addLibrary, openTestDatabase } from "@wave/client/testing";
import { median, printMeta } from "./measure.ts";
import { timedReplays } from "./replaySteps.ts";

const quick = process.argv.includes("--quick");
const runs = quick ? 3 : 7;

/** The reference phone's counts (spec #1432). */
const ENTRIES = 26_730;
const KNOWN = 20_538;
// Playlist entries hold 15,000 videos (some in several playlists); the rest of the known
// videos were only streamed: before streamed plays were recorded, and since.
const ENTRY_VIDEOS = 15_000;
const STREAMED_TOTALS = KNOWN - ENTRY_VIDEOS;
/** The Archive playlist's entries: the first ones. */
const ARCHIVE = 3_858;

const video = (n: number) => `v${n.toString(36).padStart(10, "0")}`;
const song = (n: number) =>
  writePlaylistYtSong({
    videoId: video(n),
    title: `Song ${n}`,
    artists: [`Artist ${n % 900}`],
    album: `Album ${n % 2_000}`,
    durationMs: 200_000 + (n % 60_000),
    artworkUrl: `https://lh3.googleusercontent.com/${video(n)}=w544-h544`,
    explicit: n % 7 === 0,
  });

const seed = async () => {
  const db = await openTestDatabase();
  addLibrary(db, { tracks: 300, artists: 30, albums: 40 });
  const playlists = Array.from({ length: 60 }, (_, n) =>
    db
      .insert(schema.playlists)
      .values({ name: `Playlist ${n}`, createdAt: n, updatedAt: n, changedAt: n })
      .returning({ id: schema.playlists.id })
      .get(),
  );
  for (let start = 0; start < ENTRIES; start += 500) {
    const items = [];
    for (let n = start; n < Math.min(ENTRIES, start + 500); n++)
      items.push({
        playlistId:
          n < ARCHIVE ? playlists[0]!.id : playlists[1 + (n % (playlists.length - 1))]!.id,
        ytSong: song(n % ENTRY_VIDEOS),
        orderKey: `k${n.toString(36).padStart(6, "0")}`,
        addedAt: 1_700_000_000_000 + n,
        changedAt: n,
      });
    db.insert(schema.playlistItems).values(items).run();
  }
  // Songs streamed: each a song of its own, known by its video (`song_aliases`), with its totals.
  for (let start = 0; start < STREAMED_TOTALS; start += 500) {
    const ids = Array.from(
      { length: Math.min(STREAMED_TOTALS, start + 500) - start },
      (_, i) => start + i,
    );
    db.insert(schema.songs)
      .values(
        ids.map((n) => ({
          id: n + 1,
          creditSource: "stream" as const,
          title: video(n),
          artist: "",
        })),
      )
      .run();
    db.insert(schema.songAliases)
      .values(ids.map((n) => ({ alias: `v:${video(ENTRY_VIDEOS + n)}`, songId: n + 1 })))
      .run();
    db.insert(schema.songTotals)
      .values(
        ids.map((n) => ({
          songId: n + 1,
          plays: 1,
          countedPlays: 1,
          listenedMs: 60_000,
          countedListenedMs: 60_000,
          lastPlayedAt: n,
        })),
      )
      .run();
  }
  return { db, archive: playlists[0]!.id };
};

const { db, archive } = await seed();
const count = (rows: unknown) => (rows as unknown[]).length;
/** A read's videos, as the app gathers them from its rows in steps after it (#1452). */
const videos = (rows: unknown) =>
  finishSteps(uniqueVideosSteps(rows as Parameters<typeof uniqueVideosSteps>[0])).length;
const reads: readonly [
  string,
  (d: LibraryDatabase) => unknown,
  number,
  (read: unknown) => number,
][] = [
  ["read Home's mix playlist entries", (d) => mixPlaylisted(d), ENTRIES, count],
  ["read the videos the owner knows", (d) => knownVideoRows(d), KNOWN, videos],
  ["read Home's playlist seed ids", (d) => playlistEntryVideoIdRows(d), ENTRY_VIDEOS, videos],
  // Its read: the app works its rows into entries in steps after (`playlistOpeningSteps`).
  ["open the playlist", (d) => readPlaylistOpening(d, archive)?.items, ARCHIVE, count],
];
for (const [, read, rows, made] of reads)
  assert.equal(made(read(db)), rows, "the seed has the phone's row counts");

const { steps, connection, now } = timedReplays(db);
// One share for every caller, as the Library store keeps.
const replay = offThread.sharedReplays(connection, now);

/** [read] with its passes counted (each pass runs it from the top). */
const counted = (read: (d: LibraryDatabase) => unknown) => {
  const counter = { passes: 0, read: (d: LibraryDatabase) => (counter.passes++, read(d)) };
  return counter;
};

const round = (ms: number) => Number(ms.toFixed(1));

printMeta({ runs, entries: ENTRIES, knownVideos: KNOWN });
for (const [operation, read] of reads) {
  const first: number[] = [];
  const again: number[] = [];
  const burst: number[] = [];
  const longest: number[] = [];
  let passes = { first: 0, again: 0, burst: 0 };
  for (let run = 0; run < runs; run++) {
    // A new function each run: the first time this read runs.
    const fresh = counted((d) => read(d));
    steps.length = 0;
    first.push((await replay(fresh.read)).heldMs);
    const firstPasses = fresh.passes;
    fresh.passes = 0;
    again.push((await replay(fresh.read)).heldMs);
    const againPasses = fresh.passes;
    fresh.passes = 0;
    const three = await Promise.all([replay(fresh.read), replay(fresh.read), replay(fresh.read)]);
    burst.push(three.reduce((sum, { heldMs }) => sum + heldMs, 0));
    longest.push(Math.max(...steps));
    passes = { first: firstPasses, again: againPasses, burst: fresh.passes };
  }
  console.log(
    JSON.stringify({
      kind: "read",
      operation,
      firstMs: round(median(first)),
      againMs: round(median(again)),
      threeAtOnceMs: round(median(burst)),
      longestStepMs: round(median(longest)),
      passes,
    }),
  );
}
