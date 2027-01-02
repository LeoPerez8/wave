import assert from "node:assert/strict";
import { test } from "node:test";

import { createLogBatches } from "./logBatches.ts";

const setup = () => {
  let now = 0;
  let inUse = false;
  let moving = false;
  let due: { at: number; run: () => void } | null = null;
  const written: number[] = [];
  const batches = createLogBatches({
    now: () => now,
    inUse: () => inUse,
    moving: () => moving,
    write: () => written.push(now),
    later: (ms, run) => {
      const mine = { at: now + ms, run };
      due = mine;
      return () => {
        if (due === mine) due = null;
      };
    },
  });
  return {
    batches,
    written,
    use: (next: boolean) => void (inUse = next),
    move: (next: boolean) => void (inUse = moving = next),
    /** Time goes on to [to], running what comes due. */
    until: (to: number) => {
      while (due !== null && due.at <= to) {
        const { at, run } = due;
        due = null;
        now = at;
        run();
      }
      now = to;
    },
    idle: () => due === null,
  };
};

test("entries are written together two seconds after the first, and nothing waits at rest", () => {
  const { batches, written, until, idle } = setup();
  batches.added(1);
  until(1500);
  batches.added(2);
  until(5000);
  assert.deepEqual(written, [2000]);
  assert.ok(idle());
});

test("a batch due while Wave is in use waits for it to rest (#3390)", () => {
  const { batches, written, until, use } = setup();
  batches.added(1);
  use(true);
  until(3400);
  assert.deepEqual(written, []);
  use(false);
  until(5000);
  assert.deepEqual(written, [3500]);
});

test("a batch waits ten seconds at most for the quiet, and a hundred entries ask at once", () => {
  const { batches, written, until, use } = setup();
  use(true);
  batches.added(1);
  for (let waiting = 2; waiting <= 300; waiting++) batches.added(waiting);
  until(9999);
  assert.deepEqual(written, []);
  until(20_000);
  assert.deepEqual(written, [10_000]);
  use(false);
  for (let waiting = 1; waiting <= 100; waiting++) batches.added(waiting);
  until(20_001);
  assert.deepEqual(written, [10_000, 20_000]);
});

test("a finger or a transition holds a batch however long it lasts, until its end is surely lost", () => {
  const { batches, written, until, move } = setup();
  batches.added(1);
  move(true);
  until(45_000);
  assert.deepEqual(written, []);
  move(false);
  until(46_000);
  assert.deepEqual(written, [45_500]);
  batches.added(1);
  move(true);
  until(120_000);
  assert.deepEqual(written, [45_500, 106_000]);
});

test("a flood under a finger is written before it fills the memory", () => {
  const { batches, written, until, move } = setup();
  move(true);
  for (let waiting = 1; waiting <= 1_000; waiting++) batches.added(waiting);
  until(1000);
  assert.deepEqual(written, [0]);
});

test("entries taken by something that couldn't wait leave no batch behind", () => {
  const { batches, written, until } = setup();
  batches.added(1);
  batches.taken();
  until(9000);
  assert.deepEqual(written, []);
  batches.added(1);
  until(20_000);
  assert.deepEqual(written, [11_000]);
});
