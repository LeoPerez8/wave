/** #2928: one batch at a time, from the open app or Android's job, ended for a run by hand. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AutoFixEnd } from "@wave/core";

import { createAutoFixTurns } from "./autoFixTurns.ts";

/** Turns whose batches last until `finish` or their signal ends them. */
const turns = () => {
  const state = {
    events: [] as string[],
    away: true,
    together: 0,
    most: 0,
    finish: (_ended: AutoFixEnd) => {},
  };
  const api = createAutoFixTurns({
    batch: async (signal) => {
      state.events.push("batch");
      state.together += 1;
      state.most = Math.max(state.most, state.together);
      const ended = await new Promise<AutoFixEnd>((resolve) => {
        state.finish = resolve;
        signal.addEventListener("abort", () => resolve("time"));
      });
      state.together -= 1;
      return ended;
    },
    save: async () => void state.events.push("save"),
    jobDone: (nextMs) => void state.events.push(`job done, next in ${nextMs}`),
    away: () => state.away,
  });
  return { state, api };
};

const HOUR = 60 * 60_000;

test("the job runs a batch, saves what it did, then lets Android go", async () => {
  const { state, api } = turns();
  const job = api.serveJob();
  void api.serveJob();
  state.finish("done");
  await job;
  assert.deepEqual(state.events, ["batch", "save", `job done, next in ${6 * HOUR}`]);
  assert.equal(api.going(), false);
});

test("the job never runs a batch beside the open app's: it waits for that one", async () => {
  const { state, api } = turns();
  const open = api.run();
  const job = api.serveJob();
  state.finish("full");
  assert.equal(await open, "full");
  await job;
  assert.deepEqual(state.events, ["batch", "save", `job done, next in ${HOUR / 6}`]);
  assert.equal(state.most, 1);
});

test("a run started by hand waits only for the batch to let go, and it has once it resolves", async () => {
  const { state, api } = turns();
  await api.stop();
  const job = api.serveJob();
  await api.stop();
  assert.equal(api.going(), false);
  assert.equal(state.together, 0);
  await job;
  assert.deepEqual(state.events, ["batch", "save", `job done, next in ${HOUR / 6}`]);
});

test("Android stopping the job ends the batch with Wave closed, not with Wave on screen", async () => {
  const { state, api } = turns();
  state.away = false;
  const open = api.run();
  api.stopJob();
  assert.equal(api.going(), true);
  state.away = true;
  api.stopJob();
  assert.equal(await open, "time");
});

test("with lookups off the job isn't asked for again", async () => {
  const { state, api } = turns();
  const job = api.serveJob();
  state.finish("off");
  await job;
  assert.equal(state.events.at(-1), "job done, next in null");
});
