import assert from "node:assert/strict";
import { test } from "node:test";

import { spreadDelay } from "./selectionSpread.ts";

const row = (index: number) => ({ left: 0, right: 400, top: index * 56, bottom: index * 56 + 56 });
const check = (index: number) => ({
  left: 20,
  right: 44,
  top: index * 56 + 16,
  bottom: index * 56 + 40,
});
const delays = (entering: boolean) =>
  [3, 4, 2, 5, 9, 40].map((index) => spreadDelay(row(3), check(index), entering));

test("checks open from the held row outwards, and close back towards it", () => {
  assert.deepEqual(delays(true), [0, 35, 35, 70, 210, 210]);
  assert.deepEqual(delays(false), [210, 175, 175, 140, 0, 0]);
});

test("a tile's neighbours beside it wait as those above it do", () => {
  const tile = { left: 0, right: 160, top: 0, bottom: 200 };
  const beside = { left: 300, right: 324, top: 8, bottom: 32 };
  assert.equal(spreadDelay(tile, beside, true), 35);
});

test("with no held item, or a check that can't be measured, nothing waits", () => {
  assert.equal(spreadDelay(undefined, check(1), true), 0);
  assert.equal(spreadDelay(row(1), undefined, false), 0);
  assert.equal(spreadDelay({ ...row(1), bottom: 56 }, check(4), true), 0);
});
