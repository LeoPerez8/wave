import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { createScrollHold } from "./scrollHold.ts";

const scene = (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const done: string[] = [];
  const hold = createScrollHold();
  return {
    done,
    hold,
    run: (name: string) => hold.run(() => done.push(name)),
    ...hold.handlers,
  };
};

test("a grid at rest changes at once", (t) => {
  const { done, run } = scene(t);
  run("a");
  assert.deepEqual(done, ["a"]);
});

test("a drag holds every arrival until the finger lifts, in order", (t) => {
  const { done, run, onScrollBeginDrag, onScrollEndDrag } = scene(t);
  onScrollBeginDrag();
  run("a");
  run("b");
  onScrollEndDrag();
  run("c");
  assert.deepEqual(done, []);
  t.mock.timers.tick(60);
  assert.deepEqual(done, ["a", "b", "c"]);
});

for (const flingFirst of [false, true])
  test(`a fling holds them until it stops, heard ${flingFirst ? "before" : "after"} the drag ends`, (t) => {
    const { done, run, ...on } = scene(t);
    on.onScrollBeginDrag();
    run("a");
    if (flingFirst) on.onMomentumScrollBegin();
    on.onScrollEndDrag();
    if (!flingFirst) on.onMomentumScrollBegin();
    t.mock.timers.tick(500);
    assert.deepEqual(done, []);
    on.onMomentumScrollEnd();
    assert.deepEqual(done, ["a"]);
  });

test("a finger that catches the list goes on holding", (t) => {
  const { done, run, ...on } = scene(t);
  on.onScrollBeginDrag();
  run("a");
  on.onScrollEndDrag();
  on.onScrollBeginDrag();
  t.mock.timers.tick(500);
  assert.deepEqual(done, []);
  on.onScrollEndDrag();
  t.mock.timers.tick(60);
  assert.deepEqual(done, ["a"]);
});

test("leaving the grid lets them in, though its scroll never ends", (t) => {
  const { done, run, hold, onScrollBeginDrag, onMomentumScrollBegin } = scene(t);
  onScrollBeginDrag();
  onMomentumScrollBegin();
  run("a");
  hold.release();
  assert.deepEqual(done, ["a"]);
  run("b");
  assert.deepEqual(done, ["a", "b"]);
});
