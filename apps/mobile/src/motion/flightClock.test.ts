import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A flight goes on from where its last frame left it, however long the phone took to draw the next.

interface Running {
  current: number;
  toValue: number;
  onStart: (self: Running, value: number, now: number) => void;
  onFrame: (self: Running, now: number) => boolean;
}
const [{ onFlightClock }] = await loadWithStubs<[typeof import("./flightClock.ts")]>(
  [import.meta.resolve("./flightClock.ts")],
  {
    "react-native-reanimated": stubModule("export const defineAnimation = (_, make) => make();"),
    "react-native-worklets": stubModule(
      "export const scheduleOnRN = (run, ...args) => run(...args); export const scheduleOnUI = scheduleOnRN;",
    ),
  },
);
const start = (to: number, from: number, ms: number): Running => {
  const running = onFlightClock(to, ms, (at) => at) as unknown as Running;
  running.onStart(running, from, 1000);
  return running;
};

test("it keeps time with frames that come as they should", () => {
  const running = start(1, 0, 160);
  for (let frame = 1; frame < 10; frame++) {
    assert.equal(running.onFrame(running, 1000 + frame * 16), false);
    assert.ok(Math.abs(running.current - frame / 10) < 1e-9);
  }
  assert.equal(running.onFrame(running, 1160), true);
  assert.equal(running.current, 1);
});

test("a stall moves it on by one step, not by all the time that passed", () => {
  const running = start(0, 1, 340);
  running.onFrame(running, 1500);
  assert.ok(Math.abs(running.current - 0.9) < 1e-9);
  running.onFrame(running, 1517);
  assert.ok(Math.abs(running.current - 0.85) < 1e-9);
});
