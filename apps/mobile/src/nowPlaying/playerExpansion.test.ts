import assert from "node:assert/strict";
import { test } from "node:test";

import { playerExpansionTransform } from "./playerExpansionGeometry.ts";

const source = { x: 10, y: 100, width: 40, height: 40 };
const target = { x: 100, y: 200, width: 200, height: 200 };

test("the mini player's artwork, credits and controls start at their source and settle at the target", () => {
  assert.deepEqual(playerExpansionTransform(source, target, 0, 300), {
    translateX: -170,
    translateY: -480,
    scaleX: 0.2,
    scaleY: 0.2,
  });
  assert.deepEqual(playerExpansionTransform(source, target, 1, 0), {
    translateX: 0,
    translateY: 0,
    scaleX: 1,
    scaleY: 1,
  });
});

test("an interrupted expansion keeps its current interpolated position", () => {
  const middle = playerExpansionTransform(source, target, 0.5, 150)!;
  assert.equal(middle.translateX, -85);
  assert.equal(middle.translateY, -240);
  assert.ok(Math.abs(middle.scaleX - 0.6) < 1e-12);
  assert.ok(Math.abs(middle.scaleY - 0.6) < 1e-12);
  assert.equal(playerExpansionTransform(source, target, 2, 0)?.scaleX, 1);
  assert.equal(playerExpansionTransform(source, target, -1, 300)?.scaleX, 0.2);
});

test("missing and zero-sized geometry uses the sheet's normal opening motion", () => {
  assert.equal(playerExpansionTransform(null, target, 0, 300), null);
  assert.equal(playerExpansionTransform(source, { ...target, width: 0 }, 0, 300), null);
});
