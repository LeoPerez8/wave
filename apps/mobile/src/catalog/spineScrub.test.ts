import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { listPassing, makeSpineScrub } from "./spineScrub.ts";

const scrubOf = (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const jumps: number[] = [];
  /** Whether covers were held as each jump drew its rows. */
  const held: boolean[] = [];
  let ticks = 0;
  const scrub = makeSpineScrub(() => ticks++);
  const go = (place: number) =>
    scrub.hear(() => {
      jumps.push(place);
      held.push(listPassing.get());
    });
  return {
    scrub,
    go,
    jumps,
    held,
    ticks: () => ticks,
    pass: (ms: number) => t.mock.timers.tick(ms),
  };
};

test("a fast scrub jumps the list a few times to the newest place, and lands on the last", (t) => {
  const { scrub, go, jumps, held, pass, ticks } = scrubOf(t);
  // 26 places in 780 ms, one every 30 ms.
  for (let place = 0; place < 26; place++) {
    go(place);
    pass(30);
  }
  assert.ok(jumps.length <= 5, `${jumps.length} jumps`);
  assert.deepEqual(
    jumps,
    [...jumps].sort((a, b) => a - b),
  );
  assert.equal(ticks(), 26);
  assert.ok(held.every(Boolean), "rows passed by load no covers");
  scrub.lift();
  assert.equal(jumps.at(-1), 25);
  assert.equal(held.at(-1), true, "its rows come before their covers");
  pass(32);
  assert.equal(listPassing.get(), false);
  const landed = jumps.length;
  pass(5000);
  assert.equal(jumps.length, landed, "nothing runs after the finger lifts");
});

test("a finger that rests has the list, and then its covers", (t) => {
  const { scrub, go, jumps, pass } = scrubOf(t);
  go(3);
  pass(31);
  assert.deepEqual(jumps, [], "the bubble comes first");
  pass(1);
  assert.deepEqual(jumps, [3]);
  go(4);
  pass(80);
  assert.deepEqual(jumps, [3, 4]);
  assert.equal(listPassing.get(), true);
  pass(160);
  assert.equal(listPassing.get(), false);
  scrub.lift();
  assert.deepEqual(jumps, [3, 4], "already there");
});

test("a tap goes there once, at its lift", (t) => {
  const { scrub, go, jumps, held, pass } = scrubOf(t);
  go(7);
  pass(10);
  scrub.lift();
  assert.deepEqual([jumps, held], [[7], [true]]);
  pass(32);
  assert.equal(listPassing.get(), false);
  pass(1000);
  assert.deepEqual(jumps, [7]);
});

test("a jump that takes long is followed by a pause, and calls that waited tick once", (t) => {
  const { scrub, jumps, pass, ticks } = scrubOf(t);
  const slow = (place: number) => () => {
    jumps.push(place);
    t.mock.timers.setTime(Date.now() + 200);
  };
  scrub.hear(slow(0));
  pass(32);
  for (const place of [1, 2, 3, 4]) scrub.hear(slow(place));
  assert.equal(ticks(), 2);
  pass(79);
  assert.deepEqual(jumps, [0]);
  pass(1);
  assert.deepEqual(jumps, [0, 4]);
  scrub.stop();
});

test("an index that goes away takes its jump with it", (t) => {
  const { scrub, go, jumps, pass } = scrubOf(t);
  go(1);
  pass(40);
  go(2);
  scrub.stop();
  pass(1000);
  assert.deepEqual(jumps, [1]);
  assert.equal(listPassing.get(), false);
});
