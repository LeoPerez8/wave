import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

const phone = { shows: [{ id: "had" }], task: async () => {} };
Object.assign(globalThis, { __followCheckTask: phone });
const shared = "globalThis.__followCheckTask";

const [, { seenTickets }] = await loadWithStubs<[unknown, typeof import("./seenTickets.ts")]>(
  [import.meta.resolve("./followCheckTask.ts"), import.meta.resolve("./seenTickets.ts")],
  {
    ...nativeStubs(),
    "react-native": stubModule("export const AppState = {};"),
    "expo-background-task": stubModule(
      `export const BackgroundTaskResult = { Success: 1, Failed: 2 };`,
    ),
    "expo-task-manager": stubModule(
      `export const defineTask = (_, run) => { ${shared}.task = run; };`,
    ),
    "@/collaboration/inviteCheck": stubModule("export const checkInvites = async () => {};"),
    "@/madeForYou/releasesForYou": stubModule("export const runReleasesForYou = async () => {};"),
    "@/library/runtime": stubModule("export const appRuntime = { runPromise: (run) => run() };"),
    "./followReleases": stubModule(`
      export const checkFollowReleases = () => async () => {
        ${shared}.shows = [...${shared}.shows, { id: "found" }];
      };
    `),
    "./knownHomeFollow": stubModule(
      `export const knownHomeFollow = { get: () => ({ shows: ${shared}.shows }) };`,
    ),
  },
);

test("a show the daily check finds before Home first opens still counts as new", async () => {
  await phone.task();
  assert.deepEqual(
    phone.shows.map((show) => show.id),
    ["had", "found"],
  );
  assert.deepEqual([...seenTickets.get()], ["had"]);
});
