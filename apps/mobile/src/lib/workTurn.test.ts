import assert from "node:assert/strict";
import { test } from "node:test";
import { createWorkTurn } from "./workTurn.ts";

test("150 screen-off slices use native turns, with timers restored on return", async () => {
  let away = true;
  let hops = 0;
  const delays: number[] = [];
  const schedule = createWorkTurn(
    () => away,
    async () => {
      hops++;
    },
    (ms, run) => {
      delays.push(ms);
      queueMicrotask(run);
      return () => {};
    },
  );
  const step = (ms = 0) => new Promise<void>((resolve) => schedule(ms, resolve));
  for (let i = 0; i < 150; i++) await step();
  assert.equal(hops, 150);
  assert.deepEqual(delays, []);
  await step(8);
  away = false;
  await step();
  assert.deepEqual(delays, [8, 0]);
});

test("cancelling a native turn and returning to the foreground before it resolves", async () => {
  let away = true;
  const timers: (() => void)[] = [];
  const schedule = createWorkTurn(
    () => away,
    async () => {},
    (_, run) => {
      timers.push(run);
      return () => {};
    },
  );
  let ran = 0;
  const cancel = schedule(0, () => ran++);
  cancel();
  schedule(0, () => ran++);
  away = false;
  await Promise.resolve();
  assert.equal(ran, 0);
  assert.equal(timers.length, 1);
  timers[0]!();
  assert.equal(ran, 1);
});

test("a missing or failed native turn falls back to a timer", async () => {
  for (const native of [undefined, () => Promise.reject(new Error("unavailable"))]) {
    const schedule = createWorkTurn(() => true, native);
    await new Promise<void>((resolve) => schedule(0, resolve));
  }
});
