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
  /** Goes to [place], whose rows take [reading] ms to be read. */
  const go = (place: number, reading = 0) =>
    scrub.hear((landed) => {
      const land = () => {
        jumps.push(place);
        held.push(listPassing.get());
        landed();
      };
      if (reading === 0) land();
      else setTimeout(land, reading);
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

test("while the finger moves the list stays, and goes where it lifts", (t) => {
  const { scrub, go, jumps, held, pass, ticks } = scrubOf(t);
  for (let place = 0; place < 26; place++) {
    go(place);
    pass(place % 2 === 0 ? 30 : 110);
  }
  assert.deepEqual(jumps, [], "a place passed over costs nothing");
  assert.equal(ticks(), 26);
  scrub.lift();
  assert.deepEqual([jumps, held], [[25], [true]], "its rows come before their covers");
  pass(32);
  assert.equal(listPassing.get(), false);
  pass(5000);
  assert.deepEqual(jumps, [25], "nothing runs after the finger lifts");
});

test("a finger that rests has the list, and then its covers", (t) => {
  const { scrub, go, jumps, pass } = scrubOf(t);
  go(3);
  pass(119);
  assert.deepEqual(jumps, []);
  pass(1);
  assert.deepEqual(jumps, [3]);
  assert.equal(listPassing.get(), true);
  pass(32);
  assert.equal(listPassing.get(), false);
  scrub.lift();
  pass(1000);
  assert.deepEqual(jumps, [3], "already there");
});

test("covers wait for rows still being read, though the finger lifts meanwhile", (t) => {
  const { scrub, go, held, pass } = scrubOf(t);
  go(3, 300);
  pass(120);
  scrub.lift();
  pass(299);
  assert.equal(listPassing.get(), true);
  pass(1);
  assert.deepEqual(held, [true]);
  pass(32);
  assert.equal(listPassing.get(), false);
});

test("a jump overtaken by another lets no covers in", (t) => {
  const { scrub, go, pass } = scrubOf(t);
  go(3, 300);
  pass(120);
  go(9, 400);
  scrub.lift();
  pass(399);
  assert.equal(listPassing.get(), true);
  pass(1);
  pass(32);
  assert.equal(listPassing.get(), false);
});

test("a tap goes there once, at its lift", (t) => {
  const { scrub, go, jumps, pass } = scrubOf(t);
  go(7);
  pass(10);
  scrub.lift();
  assert.deepEqual(jumps, [7]);
  pass(1000);
  assert.deepEqual(jumps, [7]);
});

test("calls that waited for JavaScript tick once", (t) => {
  const { scrub, go, pass, ticks } = scrubOf(t);
  go(0);
  pass(200);
  for (const place of [1, 2, 3, 4]) go(place);
  assert.equal(ticks(), 2);
  scrub.stop();
});

test("an index that goes away takes its jump with it", (t) => {
  const { scrub, go, jumps, pass } = scrubOf(t);
  go(1, 100);
  pass(120);
  go(2);
  scrub.stop();
  pass(1000);
  assert.deepEqual(jumps, [1], "one already on its way lands");
  assert.equal(listPassing.get(), false);
});
