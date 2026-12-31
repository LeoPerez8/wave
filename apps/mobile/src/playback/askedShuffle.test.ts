import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const [{ askedShuffle, askShuffle }] = await loadWithStubs<[typeof import("./askedShuffle.ts")]>(
  [import.meta.resolve("./askedShuffle.ts")],
  { "@/lib/afterPaint": stubModule(`export const afterPaint = () => globalThis.__painted;`) },
);
const paints = () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  Object.assign(globalThis, { __painted: promise });
  return resolve;
};

test("the button shows shuffle as asked before the queue is reordered, and then what it says", async () => {
  const painted = paints();
  const reorder = Promise.withResolvers<void>();
  let reordering = false;
  const done = askShuffle(true, () => {
    reordering = true;
    return reorder.promise;
  });
  assert.equal(askedShuffle.get(), true);
  assert.equal(reordering, false, "nothing is read before the tap is painted");
  painted();
  await new Promise(setImmediate);
  assert.equal(reordering, true);
  assert.equal(askedShuffle.get(), true);
  reorder.resolve();
  await done;
  assert.equal(askedShuffle.get(), null);
});

test("two quick taps show the second, and a failure gives the button back to the queue", async () => {
  paints()();
  const first = askShuffle(true, async () => {});
  const second = askShuffle(false, async () => {
    await first;
    assert.equal(askedShuffle.get(), false);
    throw new Error("the player is gone");
  });
  await assert.rejects(second);
  assert.equal(askedShuffle.get(), null);
});
