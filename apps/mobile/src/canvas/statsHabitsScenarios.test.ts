import assert from "node:assert/strict";
import { test } from "node:test";
import { statsHabits, type HabitPlay } from "@wave/core";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

test("Habits has a Friday evening to tap even at midnight on New Year's Day (#3374)", async (t) => {
  const now = new Date(2027, 0, 1).getTime();
  t.mock.timers.enable({ apis: ["Date"], now });
  const plays: HabitPlay[] = [];
  Object.assign(globalThis, { canvasHabitPlays: plays });
  const [{ STATS_HABITS_SCENARIOS }] = await loadWithStubs<
    [typeof import("./statsHabitsScenarios.ts")]
  >([import.meta.resolve("./statsHabitsScenarios.ts")], {
    "./historyScenarios": stubModule("export const madeUpSong = () => ({});"),
    "./screenScenarios": stubModule("export const releaseNoticeSaid = async () => {};"),
    "./madeUpPlays": stubModule(`
      const plays = globalThis.canvasHabitPlays;
      export const replacePlays = async fill => fill((song, startedAt, listenedMs) =>
        plays.push({ id: plays.length + 1, songId: 1, startedAt, listenedMs }));
    `),
  });
  await STATS_HABITS_SCENARIOS.find(({ name }) => name === "stats-habits")!.open();
  const { hours } = statsHabits({ now, plays, artists: [], runBefore: 0 });
  assert.ok(hours, "the map needs seven listening days");
  assert.ok(hours[9 * 7 + 4]!.listenedMs > 0);
  assert.ok(plays.every(({ startedAt }) => startedAt < now));
});
