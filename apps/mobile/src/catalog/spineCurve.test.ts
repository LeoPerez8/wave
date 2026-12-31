import assert from "node:assert/strict";
import { test } from "node:test";

import { curvedPlace, curveReach, spineCurve } from "./spineCurve.ts";

const letters = spineCurve({ characters: 1, labelHeight: 14, slotHeight: 16, room: 324 });
const years = spineCurve({ characters: 4, labelHeight: 14, slotHeight: 16, room: 324 });
const place = (steps: number, open = 1, curve = letters) =>
  curvedPlace(steps * 16, open, true, curve);

test("at rest every place is where the spine draws it", () => {
  for (const steps of [-3, 0, 1, 12]) {
    const { x, y, scale, opacity } = place(steps, 0);
    assert.deepEqual([Math.abs(x), Math.abs(y), scale, opacity], [0, 0, 1, 1]);
  }
});

test("the chosen place is the largest and furthest from the edge, and its neighbours fall away", () => {
  const near = [0, 1, 2, 3, 4].map((steps) => place(steps));
  for (const [at, one] of near.slice(1).entries()) {
    assert.ok(one.scale < near[at]!.scale && one.x > near[at]!.x);
  }
  assert.ok(near[0]!.scale > 3 && near[0]!.y === 0);
  assert.deepEqual(place(-2).x, place(2).x);
  assert.ok(Math.abs(place(12).x) < 0.01 && place(12).scale < 1.001, "the rest stay put");
});

test("grown words keep clear of each other, letters and years alike", () => {
  for (const curve of [letters, years])
    for (let steps = 0; steps < 8; steps++) {
      const [one, next] = [place(steps, 1, curve), place(steps + 1, 1, curve)];
      const between = 16 + next.y - one.y;
      // A line's letters fill about two thirds of it.
      assert.ok(between >= ((one.scale + next.scale) / 2) * 14 * 0.66, `step ${steps}: ${between}`);
    }
});

test("a wide word grows less than a letter and never leaves the screen", () => {
  assert.ok(place(0, 1, years).scale < place(0).scale);
  for (const [labelHeight, room] of [
    [14, 324],
    [18.2, 324],
    [18.2, 150],
  ] as const) {
    const curve = spineCurve({ characters: 4, labelHeight, slotHeight: 16, room });
    assert.ok(curveReach(curve, 4, labelHeight) <= room - 8 + 1e-9, `${labelHeight} in ${room}`);
  }
});

test("where words are thinned out, only the chosen one of the hidden shows, and alone", () => {
  const tight = spineCurve({ characters: 1, labelHeight: 14, slotHeight: 8, room: 324 });
  assert.equal(curvedPlace(0, 1, false, tight).opacity, 1);
  assert.equal(curvedPlace(8, 1, false, tight).opacity, 0);
  assert.equal(curvedPlace(8, 1, true, tight).opacity, 0);
  assert.equal(curvedPlace(32, 1, true, tight).opacity, 1);
  assert.equal(curvedPlace(0, 0, false, tight).opacity, 0, "gone again as the curve closes");
});
