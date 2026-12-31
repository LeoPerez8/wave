import assert from "node:assert/strict";
import { test } from "node:test";

import { hourLabelPlace, slidSquare } from "./hourLabelPlace.ts";

const room = { left: 16, top: 80, right: 368, bottom: 832 };
const size = { width: 180, height: 54 };
const square = (left: number, top: number) => ({ left, top, right: left + 23, bottom: top + 20 });

test("the label stands over the square, centred on it", () => {
  assert.deepEqual(hourLabelPlace(square(180, 300), size, room), { left: 101.5, top: 232 });
});

test("it stays on screen at the map's sides, and goes under the finger with no room over it", () => {
  assert.equal(hourLabelPlace(square(60, 300), size, room).left, 16);
  assert.equal(hourLabelPlace(square(337, 300), size, room).left, 188);
  const under = hourLabelPlace(square(180, 100), size, room);
  assert.ok(under.top > 120);
});

test("a finger is always on a square, those past the edge included", () => {
  const at = (x: number, y: number) => slidSquare(x, y, 300, 154, 12, 7);
  assert.equal(at(0, 0), 0);
  assert.equal(at(299, 153), 83);
  assert.equal(at(30, 23), 8);
  assert.equal(at(-20, 400), 6);
  assert.equal(at(500, -5), 77);
});
