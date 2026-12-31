import assert from "node:assert/strict";
import { test } from "node:test";

import { flightStubs } from "../perf/flightPhoneStub.ts";
import { loadWithStubs } from "../perf/renderHarness.ts";

const [{ leaveOnUi }] = await loadWithStubs<[typeof import("./sheetLeave.ts")]>(
  [import.meta.resolve("./sheetLeave.ts")],
  flightStubs,
);

/** A UI thread whose frames come at the times the test gives. */
const frames = () => {
  let next: ((at: number) => void) | undefined;
  Object.assign(globalThis, {
    requestAnimationFrame: (run: (at: number) => void) => void (next = run),
  });
  return (at: number) => {
    const run = next;
    next = undefined;
    run?.(at);
  };
};
const box = (value: number) => ({ get: () => value, set: (to: number) => void (value = to) });
const leaving = (from = 1) => {
  const draw = frames();
  const progress = box(from);
  const run = box(1);
  let gone = 0;
  leaveOnUi(progress as never, run as never, 1, 140, () => void gone++);
  return { draw, progress, run, gone: () => gone };
};

test("a sheet leaves in small steps, though what it opened holds the UI thread up", () => {
  const { draw, progress, gone } = leaving();
  let at = 1000;
  let before = 1;
  draw(at);
  assert.equal(progress.get(), 1);
  for (const wait of [16, 60, 90, 16, 16, 16, 16, 16, 16, 16]) {
    draw((at += wait));
    assert.ok(progress.get() <= before);
    assert.ok(before - progress.get() < 0.4, `${before} to ${progress.get()} in one frame`);
    before = progress.get();
  }
  assert.equal(progress.get(), 0);
  assert.equal(gone(), 1);
});

test("a leave called off moves nothing more, and one that never showed is gone at once", () => {
  const stopped = leaving();
  stopped.draw(0);
  stopped.run.set(0);
  stopped.draw(16);
  stopped.draw(400);
  assert.deepEqual([stopped.progress.get(), stopped.gone()], [1, 0]);
  assert.equal(leaving(0).gone(), 1);
});
