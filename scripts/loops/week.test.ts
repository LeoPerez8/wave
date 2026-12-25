import assert from "node:assert/strict";
import test from "node:test";
import { parseDefinition, type Attempt, type Round } from "./format.ts";
import { weekOf } from "./week.ts";

const definition = parseDefinition({
  name: "invented",
  trackingIssue: 1,
  score: { name: "ms", better: "lower", target: 100, noise: 10 },
  coverage: { minSamples: 1, maxAgeDays: 1, conditions: [] },
  inventory: [{ name: "home", weight: 1 }],
  hardLimits: [],
  guardMetrics: [],
  paths: [],
  autonomy: { level: "owner" },
  limits: { hours: 1, roundsWithoutGain: 3 },
});
const NOW = "2026-01-20T13:00:00.000Z";
const at = (day: number) => `2026-01-${String(day).padStart(2, "0")}T06:00:00.000Z`;

const round = (day: number, more: Partial<Round> = {}): Round => ({
  at: at(day),
  action: "nothing",
  reason: "Nothing to do",
  item: null,
  case: null,
  score: day * 10,
  coverage: day / 100,
  uncovered: [],
  problems: [],
  limitsReached: [],
  alarmsReached: [],
  unread: [],
  unjudged: {},
  emergency: null,
  acceptance: null,
  guards: {},
  metrics: {},
  notes: [],
  openPrs: [],
  tried: [],
  autonomy: { merge: "owner", acceptedInARow: 0, mergeOnly: null },
  withoutGain: 0,
  hours: 1,
  observing: false,
  measured: true,
  damaged: [],
  ...more,
});
const attempt = (day: number, result: Attempt["result"], pr: number | null, idea = "An idea") => ({
  at: at(day),
  item: "home",
  idea,
  result,
  pr,
});
const week = (
  history: Parameters<typeof weekOf>[0]["history"]["read"],
  attempts: readonly Attempt[] = [],
) =>
  weekOf({
    definition,
    history: { read: history, damaged: [] },
    attempts: { read: attempts, damaged: [] },
    now: NOW,
  });
const everyNight = (more: Partial<Round> = {}) =>
  Array.from({ length: 10 }, (_, index) => round(index + 11, more));

test("the week's newest number is compared with the last one before the week", () => {
  const { now, before, nights } = week(everyNight());
  assert.deepEqual(now, { night: "2026-01-20", score: 200, coverage: 0.2 });
  assert.deepEqual(before, { night: "2026-01-13", score: 130, coverage: 0.13 });
  assert.deepEqual(nights, { ran: 7, missing: [], failed: [] });
});

test("a loop younger than a week is compared with its first night, or with nothing", () => {
  assert.equal(week([round(18), round(20)]).before?.night, "2026-01-18");
  assert.equal(week([round(20)]).before, null);
});

test("a night without a round is missing, but not one before the loop began", () => {
  assert.deepEqual(week([round(17), round(18), round(20)]).nights, {
    ran: 3,
    missing: ["2026-01-19"],
    failed: [],
  });
});

test("a loop that never ran misses every night", () => {
  const { now, nights } = week([]);
  assert.equal(now, null);
  assert.equal(nights.missing.length, 7);
});

test("a failed night says why and its numbers aren't used", () => {
  const failed = round(20, { measured: false, reason: "No usable measurement", score: null });
  const { now, nights } = week([round(18), round(19), failed]);
  assert.equal(now?.night, "2026-01-19");
  assert.deepEqual(nights.failed, [{ night: "2026-01-20", why: "No usable measurement" }]);
});

test("each PR counts once, by its latest state, and only this week's results", () => {
  const { shipped, givenUp, needsOwner } = week(everyNight(), [
    attempt(3, "open", 1),
    attempt(4, "accepted", 1),
    attempt(14, "open", 2),
    attempt(15, "accepted", 2),
    attempt(15, "discarded", null, "A dead end"),
    attempt(5, "open", 3, "Still waiting"),
  ]);
  assert.deepEqual(
    shipped.map(({ pr }) => pr),
    [2],
  );
  assert.deepEqual(
    givenUp.map(({ idea }) => idea),
    ["A dead end"],
  );
  assert.deepEqual(needsOwner, ["PR #3 is open: Still waiting"]);
});

test("a paused loop needs the owner until it is resumed", () => {
  const paused = everyNight({ withoutGain: 3 });
  assert.match(week(paused).needsOwner[0] ?? "", /^Paused after 3 rounds/);
  const resumed = { at: "2026-01-20T12:00:00.000Z", resumed: true } as const;
  assert.deepEqual(week([...paused, resumed]).needsOwner, []);
});

test("limits, alarms and unknown numbers of the newest night need the owner", () => {
  const { needsOwner } = week([
    round(19, { limitsReached: ["old"] }),
    round(20, { limitsReached: ["a is 9"], alarmsReached: ["b is 8"], unread: ["c"] }),
  ]);
  assert.deepEqual(needsOwner, ["Hard limit: a is 9", "Alarm: b is 8", "Nobody knows today's c"]);
});
