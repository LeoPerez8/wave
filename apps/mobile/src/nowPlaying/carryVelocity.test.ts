import assert from "node:assert/strict";
import { test } from "node:test";

import { carryVelocity } from "./carryVelocity.ts";

/** A 300/30/1 spring as Reanimated runs one: it drops a speed pointing away from its target. */
const spring = (toValue: number) => ({
  toValue,
  velocity: 0,
  current: toValue,
  lastTimestamp: 0,
  onStart(self: { current: number; velocity: number }, value: number) {
    self.current = value;
    self.velocity = 0;
  },
  onFrame(self: { current: number; velocity: number }) {
    for (let step = 0; step < 16; step++) {
      self.velocity += ((toValue - self.current) * 300 - 30 * self.velocity) / 1000;
      self.current += self.velocity / 1000;
    }
    return Math.abs(toValue - self.current) < 0.1 && Math.abs(self.velocity) < 1;
  },
});
type Fake = ReturnType<typeof spring> & {
  onStart: (self: Fake, value: number, now: number, before: unknown) => void;
  onFrame: (self: Fake) => boolean;
};
const start = (to: number, from: number, before: number | null, velocity = 0, lands = false) => {
  const own = carryVelocity(spring(to) as unknown as number, velocity, lands) as unknown as Fake;
  own.onStart(own, from, 0, before === null ? null : { velocity: before });
  return own;
};
const run = (own: Fake): number[] => {
  const path = [own.current];
  for (let frame = 0; frame < 200; frame++) {
    const done = own.onFrame(own);
    path.push(own.current);
    if (done) return path;
  }
  return assert.fail("it never ended");
};

test("a spring turned round slows down before it goes back", () => {
  const path = run(start(800, 300, -2400, 0, true));
  assert.ok(path[1]! < 300 && Math.min(...path) > 200, `${Math.min(...path)}`);
  assert.equal(path.at(-1), 800);
});

test("a finger's speed counts whichever way it points, and one from rest has none", () => {
  assert.equal(start(0, 300, null, 500).velocity, 500);
  assert.equal(start(0, 300, null, -900).velocity, -900);
  assert.equal(start(0, 300, null).velocity, 0);
});

test("a spring that lands never passes its target, from either side", () => {
  assert.equal(Math.max(...run(start(800, 100, null, 6000, true))), 800);
  assert.equal(Math.min(...run(start(800, 900, null, -6000, true))), 800);
  assert.ok(Math.max(...run(start(800, 100, null, 6000))) > 800, "another swings past");
});

test("a spring JS asks for, which it gets as a factory, keeps the speed too (#3282)", () => {
  const made = Object.assign(() => spring(800), { __isAnimationDefinition: true });
  const own = carryVelocity(made as unknown as number, 0, true) as unknown as typeof made;
  assert.equal(own.__isAnimationDefinition, true, "a shared value runs it on the UI thread");
  const started = own() as Fake;
  started.onStart(started, 300, 0, { velocity: -2400 });
  assert.equal(started.velocity, -2400);
  assert.equal(run(started).at(-1), 800);
});
