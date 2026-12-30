import assert from "node:assert/strict";
import { test } from "node:test";
import { discovery, statsWindow, type PlayEvent, type YtAlbumSong } from "@wave/core";
import { sql } from "drizzle-orm";

import { saveImportedPlays } from "./blackPlayer.ts";
import { discoveryPlays } from "./discovery.ts";
import { settleKeptTotals } from "./keptPlayTotals.ts";
import { endPlay, recordPlay } from "./playHistory.ts";
import { removePlays, restorePlays } from "./playRemovals.ts";
import { playedArtistTotals } from "./playedEntities.ts";
import { songPlayTotals } from "./stats.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 25, 12);
const WINDOW = statsWindow("month", NOW);

const stream = (videoId: string, title: string, artist: string): YtAlbumSong => ({
  videoId,
  title,
  artists: [artist],
  album: null,
  albumId: null,
  durationMs: 180_000,
  artworkUrl: null,
  explicit: false,
});

/** A whole play [days] ago: started, then ended. */
const listen = (
  db: TestDatabase,
  song: number | YtAlbumSong,
  days: number,
  { context = null, endReason = "completed", counted = true }: Partial<PlayEvent> = {},
): number => {
  const event: PlayEvent = {
    trackId: typeof song === "number" ? String(song) : `yt:${song.videoId}`,
    context,
    startedAt: NOW - days * DAY,
    listenedMs: counted ? 100_000 : 4_000,
    durationMs: 180_000,
    endReason,
    counted,
    source: "phone",
  };
  const id = recordPlay(db, event, false, typeof song === "number" ? undefined : song);
  endPlay(db, id, event);
  return id;
};
const settle = (db: TestDatabase) => {
  for (let step = 0; step < 1_000; step++) if (settleKeptTotals(db)) return;
  throw new Error("kept totals never settled");
};
/** What Discovery shows, by name: the same from the kept totals and from the history. */
const shown = (db: TestDatabase) => {
  const read = () => {
    const page = discovery(discoveryPlays(db, WINDOW), WINDOW);
    return {
      ...page,
      artists: page.artists.map(({ item, countedPlays, firstSong, stayed }) => ({
        name: item.name,
        countedPlays,
        firstSong,
        stayed,
      })),
    };
  };
  settle(db);
  const kept = read();
  db.run(sql`UPDATE played_songs SET state = 1 WHERE song = (SELECT min(song) FROM played_songs)`);
  assert.deepEqual(read(), kept);
  settle(db);
  return kept;
};

test("songs and artists first played in the period are new, streams and files alike", async () => {
  const db = await openTestDatabase();
  const old = addTrack(db, { title: "Old", artist: "Known" });
  const fresh = addTrack(db, { title: "Fresh", artist: "Known" });
  const trees = stream("vvvvvvvvvv1", "Money Trees", "Kendrick Lamar");
  const humble = stream("vvvvvvvvvv2", "HUMBLE.", "Kendrick Lamar");
  listen(db, old, 200);
  for (let i = 0; i < 6; i++) listen(db, old, 5 + i / 10);
  listen(db, fresh, 20);
  // The artist's second song is heard more: the first heard is the one that led to them.
  listen(db, trees, 25);
  listen(db, humble, 24);
  listen(db, humble, 2);

  const page = shown(db);
  assert.deepEqual(page.newMusic, { songs: 3, newPercent: 40, knownPercent: 60 });
  assert.deepEqual(
    page.songs.map(({ countedPlays }) => countedPlays),
    [2, 1, 1],
  );
  assert.deepEqual(page.artists, [
    { name: "Kendrick Lamar", countedPlays: 3, firstSong: "Money Trees", stayed: true },
  ]);
});

test("a song or artist an import knew isn't new, whatever date the import made up", async () => {
  const db = await openTestDatabase();
  const imported = addTrack(db, { title: "Imported", artist: "From BlackPlayer" });
  const sibling = addTrack(db, { title: "Sibling", artist: "From BlackPlayer" });
  const found = addTrack(db, { title: "Found", artist: "Found Artist" });
  for (let i = 0; i < 8; i++) listen(db, imported, 20 - i);
  listen(db, sibling, 4);
  listen(db, found, 3);
  // Dated inside the period, after the first play in Wave.
  saveImportedPlays(db, [{ trackId: imported, startedAt: NOW - 10 * DAY }]);

  const page = shown(db);
  // The sibling was never played before, imports included; its artist was. The import itself
  // isn't one of the period's plays.
  assert.deepEqual(page.newMusic, { songs: 2, newPercent: 20, knownPercent: 80 });
  assert.deepEqual(
    page.artists.map(({ name }) => name),
    ["Found Artist"],
  );
});

test("sources count Wave's own counted plays, and skips over every play that ended", async () => {
  const db = await openTestDatabase();
  const song = addTrack(db, { title: "Song", artist: "Artist" });
  const songs = { kind: "songs", id: null };
  const magic = { kind: "magic", id: "17" };
  for (let i = 0; i < 6; i++) listen(db, song, 1 + i, { context: songs });
  for (let i = 0; i < 3; i++) listen(db, song, 8 + i, { context: magic });
  listen(db, song, 12, { context: { kind: "replay", id: "magic:12" } });
  // Skipped before it counted: in the skipped share, not in the plays.
  listen(db, song, 13, { context: magic, endReason: "skipped", counted: false });
  // Stopped by the listener: ended, not skipped. Interrupted: neither.
  listen(db, song, 14, { context: songs, endReason: "stopped", counted: false });
  listen(db, song, 15, { context: songs, endReason: "interrupted", counted: false });
  listen(db, song, 16, { context: songs, endReason: "skipped", counted: false });
  // Before the period.
  listen(db, song, 40, { context: { kind: "search", id: null } });
  saveImportedPlays(db, [{ trackId: song, startedAt: NOW - 9 * DAY }]);

  assert.deepEqual(shown(db).sources, [
    { source: "songs", percent: 60, size: 1, skippedPercent: 13 },
    { source: "magicQueue", percent: 40, size: 4 / 6, skippedPercent: 20 },
  ]);
});

test("a song started again at once is no skip of its source", async () => {
  const db = await openTestDatabase();
  const song = addTrack(db, { title: "Song", artist: "Artist" });
  const context = { kind: "album", id: "4" };
  for (let i = 1; i <= 10; i++) {
    listen(db, song, i, { context, endReason: "skipped" });
    listen(db, song, i - 101_000 / DAY, { context });
  }
  assert.equal(shown(db).sources[0]?.skippedPercent, 0);
});

test("a play going on hasn't ended", async () => {
  const db = await openTestDatabase();
  const song = addTrack(db, { title: "Song", artist: "Artist" });
  for (let i = 0; i < 10; i++) listen(db, song, 1 + i);
  recordPlay(db, {
    trackId: String(song),
    context: null,
    startedAt: NOW - 1000,
    listenedMs: 0,
    durationMs: 180_000,
    endReason: "skipped",
    counted: false,
    source: "phone",
  });
  assert.equal(shown(db).sources[0]?.skippedPercent, 0);
});

test("a play removed from Listening History leaves Discovery, and its Undo brings it back", async () => {
  const db = await openTestDatabase();
  const song = addTrack(db, { title: "Song", artist: "Known" });
  const fresh = addTrack(db, { title: "Fresh", artist: "New Artist" });
  listen(db, song, 90);
  for (let i = 0; i < 9; i++) listen(db, song, 1 + i, { context: { kind: "songs", id: null } });
  const only = listen(db, fresh, 3, { context: { kind: "search", id: null } });
  const before = shown(db);
  assert.equal(before.newMusic?.songs, 1);
  assert.equal(before.artists.length, 1);
  assert.equal(before.sources.length, 2);

  const undo = removePlays(db, [only], NOW);
  assert.deepEqual(shown(db), { newMusic: null, songs: [], artists: [], sources: [] });
  restorePlays(db, undo, NOW + 1);
  assert.deepEqual(shown(db), before);
});

test("it agrees with the rankings Stats shows for the period", async () => {
  const db = await openTestDatabase();
  const a = addTrack(db, { title: "A", artist: "First" });
  const b = stream("vvvvvvvvvv3", "B", "Second");
  for (let i = 0; i < 4; i++) listen(db, a, 2 + i);
  for (let i = 0; i < 7; i++) listen(db, b, 3 + i / 2);
  settle(db);
  const plays = discoveryPlays(db, WINDOW);
  const counts = (rows: readonly { readonly countedPlays: number }[]) =>
    rows.map(({ countedPlays }) => countedPlays).toSorted((x, y) => x - y);
  assert.deepEqual(counts(plays.songs), counts(songPlayTotals(db, WINDOW)));
  assert.deepEqual(counts(plays.artists), counts(playedArtistTotals(db, WINDOW)));
});
