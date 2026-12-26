/// <reference types="node" />
import { statsListening, type PlayEvent, type StatsPeriod } from "@wave/core";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { saveImportedPlays } from "./blackPlayer.ts";
import { listeningHistoryAround } from "./listeningHistory.ts";
import { recordPlay } from "./playHistory.ts";
import { removePlays, restorePlays } from "./playRemovals.ts";
import { songPlayTotals } from "./stats.ts";
import { firstListedPlay, statsListeningInput } from "./statsListening.ts";
import { addTrack, openTestDatabase, traceQueries, type TestDatabase } from "./testDatabase.ts";

const NOW = new Date(2026, 11, 25, 18, 30).getTime();
const MINUTE = 60_000;
const PERIODS: readonly StatsPeriod[] = ["week", "month", "year", "all"];
const at = (daysAgo: number, hour = 12) => new Date(2026, 11, 25 - daysAgo, hour).getTime();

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

let db: TestDatabase;
beforeEach(async () => {
  db = await openTestDatabase();
});

/** The minutes in each bar. */
const bars = (period: StatsPeriod) =>
  statsListeningInput(db, period, NOW).spans.map((span) => span.listenedMs / MINUTE);

test("the total counts plays as the ranking does over the bars' range, streams included", () => {
  const file = addTrack(db, { title: "File" });
  for (const daysAgo of [0, 1, 6, 20, 200, 500]) recordPlay(db, heard(file, at(daysAgo)));
  recordPlay(db, heard("yt:abcdefghijk", at(2)), false, {
    videoId: "abcdefghijk",
    title: "Streamed",
    artists: ["Someone"],
    album: null,
    durationMs: 3 * MINUTE,
    artworkUrl: null,
    albumId: null,
    explicit: false,
  });
  recordPlay(db, heard(file, at(3), { listenedMs: 5_000, counted: false, endReason: "skipped" }));
  const counts = PERIODS.map((period) => {
    const { plays, listenedMs, spans } = statsListeningInput(db, period, NOW);
    const from = period === "all" ? null : spans[0]!.start;
    const ranked = songPlayTotals(db, { from, to: NOW });
    assert.equal(
      plays,
      ranked.reduce((sum, song) => sum + song.countedPlays, 0),
    );
    assert.equal(
      listenedMs,
      ranked.reduce((sum, song) => sum + song.listenedMs, 0),
    );
    return plays;
  });
  assert.deepEqual(counts, [4, 5, 6, 7]);
  assert.deepEqual(bars("week"), [3, 0, 0, 0, 3, 3, 3]);
  assert.deepEqual(bars("all"), [3, 18]);
});

test("the total holds no play from before its first bar", () => {
  const song = addTrack(db, { title: "Song" });
  const before = { week: at(7, 23), month: at(30, 23), year: new Date(2025, 11, 31, 23).getTime() };
  const first = { week: at(6, 0), month: at(29, 0), year: new Date(2026, 0, 1).getTime() };
  for (const period of ["week", "month", "year"] as const) {
    recordPlay(db, heard(song, before[period], { listenedMs: 30 * MINUTE }));
    recordPlay(db, heard(song, first[period]));
  }
  for (const period of PERIODS) {
    const { listenedMs, spans } = statsListeningInput(db, period, NOW);
    assert.equal(
      listenedMs,
      spans.reduce((sum, span) => sum + span.listenedMs, 0),
      period,
    );
  }
  assert.equal(statsListeningInput(db, "week", NOW).plays, 1);
});

test("imported plays count in the total and in no bar", () => {
  const song = addTrack(db, { title: "Old favourite" });
  recordPlay(db, heard(song, at(1)));
  saveImportedPlays(db, [
    { trackId: song, startedAt: at(1, 9) },
    { trackId: song, startedAt: new Date(2019, 3, 1).getTime() },
  ]);
  for (const [period, plays] of [
    ["week", 2],
    ["month", 2],
    ["year", 2],
    ["all", 3],
  ] as const) {
    const input = statsListeningInput(db, period, NOW);
    assert.equal(input.plays, plays, period);
    assert.equal(
      input.spans.reduce((sum, span) => sum + span.listenedMs, 0),
      3 * MINUTE,
      period,
    );
  }
  assert.deepEqual(bars("all"), [3], "all time starts with Wave, not with the import");
});

test("the first play with Wave is the oldest listed one, found by the history's index", () => {
  assert.equal(firstListedPlay(db), null);
  const song = addTrack(db, { title: "Song" });
  saveImportedPlays(db, [{ trackId: song, startedAt: new Date(2019, 3, 1).getTime() }]);
  const removed = recordPlay(db, heard(song, at(90)));
  recordPlay(db, heard(song, at(40)));
  recordPlay(db, heard(song, at(2)));
  removePlays(db, [removed], NOW);
  const { queries } = traceQueries(db, () => assert.equal(firstListedPlay(db), at(40)));
  assert.equal(queries.length, 1);
  assert.ok(
    queries[0]!.plan.every((step) => !step.includes("TEMP B-TREE")),
    queries[0]!.plan.join("; "),
  );
});

test("only imported plays give a total with no chart", () => {
  const song = addTrack(db, { title: "Old favourite" });
  saveImportedPlays(db, [{ trackId: song, startedAt: at(1, 9) }]);
  for (const period of PERIODS) {
    const view = statsListening(statsListeningInput(db, period, NOW), "en");
    assert.equal(view?.facts[1]?.value, "1", period);
    assert.equal(view?.chart, null, period);
  }
});

test("a removed play leaves the total and its bar, and Undo brings it back", () => {
  const song = addTrack(db, { title: "Song" });
  recordPlay(db, heard(song, at(0)));
  const gone = recordPlay(db, heard(song, at(2)));
  const before = PERIODS.map((period) => statsListeningInput(db, period, NOW));
  removePlays(db, [gone], NOW);
  for (const period of PERIODS) assert.equal(statsListeningInput(db, period, NOW).plays, 1, period);
  assert.deepEqual(bars("week"), [0, 0, 0, 0, 0, 0, 3]);
  assert.equal(statsListeningInput(db, "week", NOW).spans[4]?.latestPlayId, null);
  restorePlays(db, [gone], NOW + 1);
  assert.deepEqual(
    PERIODS.map((period) => statsListeningInput(db, period, NOW)),
    before,
  );
});

test("a bar opens Listening History at its latest play", () => {
  const song = addTrack(db, { title: "Song" });
  const latest = recordPlay(db, heard(song, at(3, 20)));
  recordPlay(db, heard(song, at(3, 8)));
  recordPlay(db, heard(song, at(0)));
  const id = statsListeningInput(db, "week", NOW).spans[3]?.latestPlayId;
  assert.equal(id, latest);
  assert.ok(listeningHistoryAround(db, latest).rows.some((row) => row.id === latest));
});

test("a period's bars take one statement, through the history's index", () => {
  recordPlay(db, heard(addTrack(db, { title: "Song" }), at(0)));
  const { queries } = traceQueries(db, () => statsListeningInput(db, "month", NOW));
  assert.equal(queries.length, 2);
  const steps = queries.flatMap(({ plan }) => plan.filter((step) => step.includes("play_events")));
  assert.ok(steps.length >= 3);
  assert.ok(
    steps.every((step) => step.startsWith("SEARCH")),
    steps.join("; "),
  );
});
