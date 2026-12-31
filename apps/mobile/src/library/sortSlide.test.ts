import assert from "node:assert/strict";
import { test } from "node:test";

import { highlightBetween, highlightOn, sortTargetAt, type SortTarget } from "./sortSlide.ts";

const pill = (left: number, top: number): SortTarget => ({
  rect: { left, top, right: left + 60, bottom: top + 32 },
  row: false,
});
const row: SortTarget = { rect: { left: 0, top: 128, right: 300, bottom: 184 }, row: true };
const targets = [pill(160, 16), pill(230, 16), pill(160, 80), pill(230, 80), row];
const list = { width: 300, height: 184 };
const at = (x: number, y: number) => sortTargetAt(x, y, targets, list);

test("a finger is on the pill under it, or the nearest one of its row", () => {
  assert.equal(at(180, 30), 0);
  assert.equal(at(260, 90), 3);
  assert.equal(at(10, 30), 0, "over the row's name");
  assert.equal(at(224, 90), 2, "between two pills");
  assert.equal(at(20, 150), 4, "a row takes its whole width");
});

test("a finger well outside the list is on nothing", () => {
  assert.equal(at(310, 90), 3);
  assert.equal(at(340, 90), -1);
  assert.equal(at(180, -30), -1);
});

test("the highlight goes from pill to pill, and out over a row's check", () => {
  const first = highlightOn(targets[0]);
  assert.deepEqual(highlightBetween(first, highlightOn(targets[1]), 0.5), {
    x: 195,
    y: 16,
    width: 60,
    height: 32,
    opacity: 1,
  });
  assert.equal(highlightOn(row).opacity, 0);
  assert.equal(highlightOn(undefined).opacity, 0);
});
