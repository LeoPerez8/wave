/// <reference types="node" />
import { habitDaysView, habitHoursView, statsHabits, type PlayEvent } from "@wave/core";
import { ne } from "drizzle-orm";
import * as Effect from "effect/Effect";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { saveImportedPlays } from "./blackPlayer.ts";
import { listeningHistoryAround } from "./listeningHistory.ts";
import { recordPlay } from "./playHistory.ts";
import { removePlays, restorePlays } from "./playRemovals.ts";
import { tracks } from "./schema.ts";
import { shownSongs } from "./songs.ts";
import {
  habitHourPlays,
  statsHabitsInput,
  statsHabitsPage,
  statsHourSongs,
} from "./statsHabits.ts";
import { statsDatabaseReads } from "./statsQueries.ts";
import { addTrack, openTestDatabase, traceQueries, type TestDatabase } from "./testDatabase.ts";

const NOW = new Date(2026, 11, 25, 20).getTime();
const MINUTE = 60_000;
const at = (month: number, day: number, hour = 12) =>
  new Date(2026, month - 1, day, hour).getTime();

let db: TestDatabase;
beforeEach(async () => {
  db = await openTestDatabase();
});

const heard = (
  trackId: number | string,
  startedAt: number,
  overrides: Partial<PlayEvent> = {},
): PlayEvent => ({
  trackId: String(trackId),
  context: null,
  startedAt,
  listenedMs: 3 * MINUTE,
  durationMs: 3 * MINUTE,
  endReason: "completed",
  counted: true,
  source: "phone",
  ...overrides,
});
const page = () => statsHabits(statsHabitsInput(db, NOW));
const reads = () => ({
  ...statsDatabaseReads(db),
  statsHabitsInput: (now: number) => Effect.sync(() => statsHabitsInput(db, now)),
  habitHourPlays: (cell: number, now: number) => Effect.sync(() => habitHourPlays(db, cell, now)),
  shownSongs: (ids: readonly number[]) => Effect.sync(() => shownSongs(db, ids)),
});
/** The days with music, as month, day and minutes. */
const days = () =>
  page().days.flatMap(({ start, listenedMs, playId }) => {
    const date = new Date(start);
    return playId === null ? [] : [[date.getMonth() + 1, date.getDate(), listenedMs / MINUTE]];
  });

test("only Wave's own counted plays of this year count", () => {
  const song = addTrack(db, { title: "So What" });
  recordPlay(db, heard(song, new Date(2025, 11, 31, 23, 59).getTime()));
  recordPlay(db, heard(song, at(1, 1, 0)));
  recordPlay(
    db,
    heard(song, at(5, 4), { listenedMs: 5_000, counted: false, endReason: "skipped" }),
  );
  recordPlay(db, heard(song, NOW + 60 * MINUTE));
  saveImportedPlays(db, [{ trackId: song, startedAt: at(6, 1) }]);
  assert.deepEqual(days(), [[1, 1, 3]]);
});

test("the map of hours reads the last 12 months in January, and the year stays the year's", () => {
  const song = addTrack(db, { title: "So What" });
  for (let day = 1; day <= 8; day++) recordPlay(db, heard(song, at(12, day, 9)));
  recordPlay(db, heard(song, new Date(2027, 0, 2, 9).getTime()));
  const now = new Date(2027, 0, 2, 20).getTime();
  const { hours, days: ofYear, streaks } = statsHabits(statsHabitsInput(db, now));
  assert.equal(
    hours?.reduce((sum, { listenedMs }) => sum + listenedMs, 0),
    9 * 3 * MINUTE,
  );
  assert.equal(ofYear.length, 2);
  assert.equal(streaks, null);
});

test("a removed play leaves its day, and Undo brings it back", () => {
  const song = addTrack(db, { title: "So What" });
  recordPlay(db, heard(song, at(5, 4)));
  const gone = recordPlay(db, heard(song, at(5, 5)));
  removePlays(db, [gone], NOW);
  assert.deepEqual(days(), [[5, 4, 3]]);
  restorePlays(db, [gone], NOW + 1);
  assert.deepEqual(days(), [
    [5, 4, 3],
    [5, 5, 3],
  ]);
});

test("a day opens Listening History at its latest play", () => {
  const song = addTrack(db, { title: "So What" });
  const latest = recordPlay(db, heard(song, at(12, 25, 18)));
  recordPlay(db, heard(song, at(12, 25, 9)));
  const today = habitDaysView(page(), "en")
    .at(-1)!
    .cells.findLast((cell) => cell !== null);
  assert.equal(today?.playId, latest);
  assert.ok(listeningHistoryAround(db, latest).rows.some((row) => row.id === latest));
});

test("an hour names the artist heard most then, of files and streams alike", () => {
  const miles = addTrack(db, { title: "So What", artist: "Miles Davis" });
  for (let day = 1; day <= 7; day++) recordPlay(db, heard(miles, at(12, day, 9)));
  // Both on a Friday at 6 PM: 6 minutes of a stream, 3 of a file.
  recordPlay(db, heard(miles, at(12, 11, 18)));
  recordPlay(db, heard("yt:v-low", at(12, 18, 18), { listenedMs: 6 * MINUTE }), false, {
    videoId: "v-low",
    title: "Low Tide",
    artists: ["Coast Radio"],
    album: null,
    durationMs: 6 * MINUTE,
    artworkUrl: null,
    explicit: false,
    albumId: null,
  });
  const { cells } = habitHoursView(page().hours!, "en");
  assert.equal(cells[9 * 7 + 4]?.said, "Friday, 6 PM to 8 PM: 9 min, mostly Coast Radio");
  assert.equal(cells[4 * 7]?.said, "Monday, 8 AM to 10 AM: 3 min, mostly Miles Davis");
});

test("each part of the day ranks its songs, a file and its stream as one", () => {
  const airbag = addTrack(db, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    durationMs: 284_000,
  });
  const other = addTrack(db, { title: "So What" });
  for (let day = 1; day <= 7; day++) recordPlay(db, heard(other, at(12, day, 9)));
  const removed = recordPlay(db, heard(other, at(12, 9, 2)));
  for (const day of [10, 11]) recordPlay(db, heard(airbag, at(12, day, 2)));
  recordPlay(db, heard("yt:v-airbag", at(12, 12, 2)), false, {
    videoId: "v-airbag",
    title: "Airbag",
    artists: ["Radiohead"],
    album: "OK Computer",
    durationMs: 284_000,
    artworkUrl: null,
    explicit: false,
    albumId: null,
  });
  removePlays(db, [removed], NOW);
  const { parts, records, streaks } = Effect.runSync(statsHabitsPage(reads(), () => NOW));
  assert.deepEqual(
    parts.map(({ id, songs }) => [
      id,
      songs.map(({ item, countedPlays }) => [
        item.source === "library" ? item.track.title : item.song.title,
        countedPlays,
      ]),
    ]),
    [
      ["morning", [["So What", 7]]],
      ["night", [["Airbag", 3]]],
    ],
  );
  assert.deepEqual(streaks, { current: null, longest: 7 });
  assert.equal(records?.day.listenedMs, 3 * MINUTE);
});

test("the run before this year counts each day with a play of Wave's own, however long", () => {
  const song = addTrack(db, { title: "So What" });
  const lastYear = (day: number) => new Date(2026, 0, 1 - day, 23, 50).getTime();
  const before = () => statsHabitsInput(db, NOW).runBefore;
  assert.equal(before(), 0);
  const ids = Array.from({ length: 400 }, (_, day) =>
    recordPlay(db, heard(song, lastYear(day + 1))),
  );
  assert.equal(before(), 400);
  // An imported play and an uncounted one keep no day of a run.
  removePlays(db, [ids[4]!], NOW);
  saveImportedPlays(db, [{ trackId: song, startedAt: lastYear(5) }]);
  recordPlay(
    db,
    heard(song, lastYear(5), { listenedMs: 5_000, counted: false, endReason: "skipped" }),
  );
  assert.equal(before(), 4);
  removePlays(db, [ids[0]!], NOW);
  assert.equal(before(), 0);
});

test("the plays are read through the history's index", () => {
  recordPlay(db, heard(addTrack(db, { title: "So What" }), at(12, 1)));
  const { queries } = traceQueries(db, () => statsHabitsInput(db, NOW));
  assert.equal(queries.length, 3);
  const steps = queries.flatMap(({ plan }) =>
    plan.filter((step) => step.includes("play_events") || step.includes("SCAN tracks")),
  );
  assert.ok(steps.length >= 3);
  assert.ok(
    steps.every((step) => step.startsWith("SEARCH")),
    steps.join("; "),
  );
});

// Friday from 6 PM to 8 PM; December 18 and 11 were Fridays.
const FRIDAY_EVENING = 9 * 7 + 4;

test("an hour's songs are those played then in the last 12 months, the most played first", () => {
  const [soWhat, airbag, creep] = ["So What", "Airbag", "Creep"].map((title) =>
    addTrack(db, { title }),
  ) as [number, number, number];
  for (const when of [at(12, 18, 18), at(12, 11, 19), at(12, 4, 18)])
    recordPlay(db, heard(airbag, when));
  recordPlay(db, heard(soWhat, at(12, 18, 19)));
  // Another hour, another day, more than 12 months ago, removed, not counted.
  recordPlay(db, heard(creep, at(12, 18, 20)));
  recordPlay(db, heard(creep, at(12, 17, 18)));
  recordPlay(db, heard(creep, new Date(2025, 11, 19, 18).getTime()));
  removePlays(db, [recordPlay(db, heard(creep, at(12, 11, 18)))], NOW);
  recordPlay(
    db,
    heard(creep, at(11, 27, 18), { listenedMs: 5_000, counted: false, endReason: "skipped" }),
  );
  saveImportedPlays(db, [{ trackId: creep, startedAt: at(11, 20, 18) }]);
  const songs = Effect.runSync(statsHourSongs(reads(), FRIDAY_EVENING, () => NOW));
  assert.deepEqual(
    songs.map(({ item, countedPlays }) => [
      item.source === "library" ? item.track.title : item.song.title,
      countedPlays,
    ]),
    [
      ["Airbag", 3],
      ["So What", 1],
    ],
  );
  assert.deepEqual(Effect.runSync(statsHourSongs(reads(), 0, () => NOW)), []);
});

test("an hour lists its songs with no file on this phone too", () => {
  const songs = ["Airbag", "Lucky", "Let Down"].map((title) => addTrack(db, { title }));
  for (const song of songs) recordPlay(db, heard(song, at(12, 11, 18)));
  db.update(tracks).set({ path: null }).where(ne(tracks.id, songs[2]!)).run();
  const listed = Effect.runSync(statsHourSongs(reads(), 9 * 7 + 4, () => NOW));
  assert.deepEqual(
    listed.map(({ item }) => item.source === "library" && item.track.id).sort(),
    [...songs].sort(),
  );
});

test("an hour's plays are looked up in the history's index, never scanned for", () => {
  recordPlay(db, heard(addTrack(db, { title: "So What" }), at(12, 18, 18)));
  const { queries } = traceQueries(db, () => habitHourPlays(db, FRIDAY_EVENING, NOW));
  assert.equal(queries.length, 1);
  const steps = queries[0]!.plan.filter((step) => step.includes("play_events"));
  assert.equal(steps.length, 1);
  assert.match(steps[0]!, /^SEARCH .*play_events_history_idx \(started_at>\? AND started_at<\?\)/);
});
