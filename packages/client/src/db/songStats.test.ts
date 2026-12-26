/// <reference types="node" />
/** #2907: what a song's stats page reads of its plays. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { songStats, songStatsYear, type PlayEvent, type YtAlbumSong } from "@wave/core";
import { sql } from "drizzle-orm";

import { selectSongDetails } from "../songDetails.ts";
import { saveImportedPlays } from "./blackPlayer.ts";
import { recordPlay } from "./playHistory.ts";
import { removePlays, restorePlays } from "./playRemovals.ts";
import { linkFileSongs } from "./songs.ts";
import { songStatsInput } from "./songStats.ts";
import { songPlayTotals } from "./stats.ts";
import { addTrack, openTestDatabase, traceQueries, type TestDatabase } from "./testDatabase.ts";

const NOW = new Date(2026, 11, 25, 18, 30).getTime();
const MINUTE = 60_000;
const at = (month: number, day: number, hour = 12, year = 2026) =>
  new Date(year, month - 1, day, hour).getTime();

let db: TestDatabase;
beforeEach(async () => {
  db = await openTestDatabase();
});

const amber: YtAlbumSong = {
  videoId: "v-amber",
  title: "Amber",
  artists: ["Night Ferry"],
  album: "Harbour",
  albumId: null,
  durationMs: 3 * MINUTE,
  artworkUrl: null,
  explicit: false,
};
const library = (title = "Amber"): number => {
  const id = addTrack(db, {
    title,
    artist: "Night Ferry",
    album: "Harbour",
    durationMs: 3 * MINUTE,
  });
  linkFileSongs(db, [id]);
  return id;
};
const heard = (
  trackId: number | string,
  startedAt: number,
  overrides: Partial<PlayEvent> = {},
): number =>
  recordPlay(
    db,
    {
      trackId: String(trackId),
      context: null,
      startedAt,
      listenedMs: 3 * MINUTE,
      durationMs: 3 * MINUTE,
      endReason: "completed",
      counted: true,
      source: "phone",
      ...overrides,
    },
    false,
    typeof trackId === "string" ? amber : undefined,
  );
const STREAM = `yt:${amber.videoId}`;
const read = (trackId: number) => songStatsInput(db, { trackId }, NOW);
const starts = (trackId: number) => read(trackId).own.map((play) => play.startedAt);

test("a file's and its stream's plays are one song's, whichever opened the page", () => {
  const trackId = library();
  heard(trackId, at(6, 1));
  heard(STREAM, at(6, 2));
  heard(library("Another"), at(6, 3));
  const input = read(trackId);
  assert.deepEqual([input.plays, input.listenedMs], [2, 6 * MINUTE]);
  assert.deepEqual(starts(trackId), [at(6, 1), at(6, 2)]);
  assert.deepEqual(songStatsInput(db, { song: amber }, NOW), input);
});

test("a stream heard under another album joins the file it plays as", () => {
  const trackId = library();
  const elsewhere = { ...amber, album: "Best Of" };
  for (const day of [1, 2])
    recordPlay(
      db,
      {
        trackId: STREAM,
        context: null,
        startedAt: at(6, day),
        listenedMs: 3 * MINUTE,
        durationMs: 3 * MINUTE,
        endReason: "completed",
        counted: true,
        source: "phone",
      },
      false,
      elsewhere,
    );
  heard(trackId, at(6, 3));
  const other = library("Another");
  for (const day of [1, 2]) heard(other, at(7, day));
  const input = songStatsInput(db, { trackId, song: elsewhere }, NOW);
  assert.equal(input.plays, 3);
  assert.equal(input.yearPlace, 1, "its plays rank together");
});

test("imported plays count in the total alone", () => {
  const trackId = library();
  heard(trackId, at(6, 1));
  saveImportedPlays(db, [
    { trackId, startedAt: at(1, 1, 0, 2019) },
    { trackId, startedAt: at(5, 1) },
  ]);
  assert.equal(read(trackId).plays, 3);
  assert.deepEqual(starts(trackId), [at(6, 1)]);
});

test("a play removed from Listening History leaves everything, and Undo brings it back", () => {
  const trackId = library();
  heard(trackId, at(6, 1));
  const gone = heard(STREAM, at(6, 2));
  const before = read(trackId);
  removePlays(db, [gone], NOW);
  assert.equal(read(trackId).plays, 1);
  assert.deepEqual(starts(trackId), [at(6, 1)]);
  restorePlays(db, [gone], NOW + 1);
  assert.deepEqual(read(trackId), before);
});

test("a play the listener started again at once is no play left unfinished", () => {
  const trackId = library();
  heard(trackId, at(6, 1), { listenedMs: MINUTE, endReason: "skipped" });
  heard(STREAM, at(6, 1) + MINUTE + 500);
  heard(trackId, at(6, 2), { listenedMs: MINUTE, endReason: "skipped" });
  heard(library("Another"), at(6, 2) + MINUTE + 500);
  const own = read(trackId).own.map(({ ended, finished }) => [ended, finished]);
  assert.deepEqual(own, [
    [false, false],
    [true, true],
    [true, false],
  ]);
});

test("an early skip or a play left paused ended unfinished; one interrupted or going on hasn't ended", () => {
  const trackId = library();
  const unfinished = { listenedMs: MINUTE } as const;
  heard(trackId, at(6, 1));
  heard(trackId, at(6, 2), { listenedMs: 4_000, counted: false, endReason: "skipped" });
  heard(trackId, at(6, 3), { ...unfinished, endReason: "stopped" });
  heard(trackId, at(6, 4), { ...unfinished, endReason: "interrupted" });
  // Paused now: on record as stopped until it goes on.
  const now = heard(trackId, at(6, 5), { ...unfinished, endReason: "stopped" });
  db.run(sql`UPDATE play_events SET ongoing = 1 WHERE id = ${now}`);
  const input = read(trackId);
  assert.equal(input.plays, 4);
  assert.deepEqual(
    input.own.map(({ counted, ended, finished }) => [counted, ended, finished]),
    [
      [true, true, true],
      [false, true, false],
      [true, true, false],
      [true, false, false],
      [true, false, false],
    ],
  );
});

test("its place this year is where the ranking's rule puts it, last year's plays aside", () => {
  const songs = ["One", "Two", "Three", "Four"].map(library);
  const plays = [
    [at(2, 1), at(3, 1)],
    [at(2, 2), at(3, 2)],
    [at(1, 1, 0)],
    [at(12, 31, 23, 2025), at(12, 30, 9, 2025), at(12, 29, 9, 2025)],
  ];
  songs.forEach((song, index) => plays[index]!.forEach((start) => heard(song, start)));
  assert.deepEqual(
    songs.map((song) => read(song).yearPlace),
    [2, 1, 3, null],
  );
  const ranked = songPlayTotals(db, songStatsYear(NOW)).toSorted(
    (a, b) => b.countedPlays - a.countedPlays || b.latestPlayAt - a.latestPlayAt,
  );
  assert.deepEqual(
    ranked.map(({ song }) => song),
    [songs[1], songs[0], songs[2]].map((id) => ({ kind: "library", id })),
  );
});

test("the total agrees with Song Details and with the ranking of all time", () => {
  const trackId = library();
  for (const day of [1, 2, 3]) heard(day === 2 ? STREAM : trackId, at(6, day));
  // Another phone's clock ahead.
  heard(trackId, NOW + 60 * MINUTE);
  const { plays } = read(trackId);
  assert.equal(plays, 3);
  assert.equal(selectSongDetails(db, { trackId }, NOW).plays, plays);
  assert.equal(songPlayTotals(db, { from: null, to: NOW })[0]?.countedPlays, plays);
  assert.equal(starts(trackId).length, 3);
});

test("a song never played shows nothing, and reading it writes nothing", () => {
  const trackId = library();
  const { queries } = traceQueries(db, () => {
    const input = read(trackId);
    assert.deepEqual([input.plays, input.yearPlace, input.own.length], [0, null, 0]);
    assert.equal(songStats(input, "en"), null);
  });
  assert.ok(queries.every((query) => /^\s*(SELECT|WITH)/i.test(query.sql)));
});

test("its plays are read by the song's index", () => {
  const trackId = library();
  heard(trackId, at(6, 1));
  const { queries } = traceQueries(db, () => read(trackId));
  const own = queries.find((query) => query.sql.includes("end_reason"));
  assert.ok(
    own?.plan.some((step) => step.includes("play_events_song_idx")),
    own?.plan.join("; "),
  );
});
