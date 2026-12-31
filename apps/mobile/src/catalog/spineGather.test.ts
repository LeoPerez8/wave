import assert from "node:assert/strict";
import { test } from "node:test";

import type { SpineLayout } from "@wave/core";

import { gatheredPlaces } from "./spineGather.ts";

const layout = (count: number, slotHeight: number, every = 1): SpineLayout => ({
  slotHeight,
  height: count * slotHeight,
  slots: Array.from({ length: count }, (_, at) => ({
    letter: String(at),
    target: { letter: String(at), index: at },
    label: at % every === 0,
  })),
});
const ends = (old: SpineLayout, now: SpineLayout) =>
  gatheredPlaces(old, now).map(({ top, by }) => top + by);

test("letters gather in even groups where the months will be", () => {
  assert.deepEqual(ends(layout(27, 16), layout(3, 16)), [
    ...Array(9).fill(0),
    ...Array(9).fill(16),
    ...Array(9).fill(32),
  ]);
});

test("a tighter spine gathers on the middle of each new place, and only what was drawn moves", () => {
  assert.deepEqual(ends(layout(4, 8, 2), layout(2, 16)), [4, 20]);
});

test("months spread out as letters come back, and a spine that goes away moves nothing", () => {
  assert.deepEqual(ends(layout(3, 16), layout(27, 16)), [0, 144, 288]);
  assert.deepEqual(ends(layout(3, 16), layout(0, 0)), [0, 16, 32]);
});
