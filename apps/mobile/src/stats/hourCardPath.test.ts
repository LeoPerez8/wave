import assert from "node:assert/strict";
import { test } from "node:test";

import { MOTION_MS } from "@wave/core";

import { loadWithStubs } from "../perf/renderHarness.ts";

const [{ CARD_SHARE, hourCardAt, hourCardScroll, hourCoverAt, hourRoomAt, hourRowAt }] =
  await loadWithStubs<[typeof import("./hourCardPath.ts")]>(
    [import.meta.resolve("./hourCardPath.ts")],
    {},
  );

const square = { left: 290, top: -104, right: 313, bottom: -84 };
const LAST = 4;

test("the card leaves from the square and rests in the room opened for it", () => {
  const from = hourCardAt(0, square, 336, 296);
  assert.deepEqual(
    [from.left, from.top, from.width, from.height, from.card],
    [290, -104, 23, 20, 0],
  );
  const rests = hourCardAt(1, square, 336, 296);
  assert.deepEqual(
    [rests.left, rests.top, rests.width, rests.height, rests.card],
    [0, 0, 336, 296, 1],
  );
  assert.equal(hourRoomAt(0), 0);
  assert.equal(hourRoomAt(0.95), 1);
});

test("the card is seen to leave its square within 50 ms of the tap", () => {
  const progress = 50 / (MOTION_MS.hourToCard * CARD_SHARE);
  const { width, height } = hourCardAt(progress, square, 336, 296);
  assert.ok(width > 23 * 3 && height > 20 * 3);
});

test("the covers come out of the middle, the most played first, each to its own row", () => {
  const middle = { x: 168, y: 148 };
  const cover = (filled: number, index: number) =>
    hourCoverAt(filled, index, middle, 12, 12 + 56 * index);
  assert.equal(cover(0, 0).opacity, 0);
  assert.deepEqual(cover(0, 0).transform, [
    { translateX: 144 },
    { translateY: 124 },
    { scale: 0.25 },
  ]);
  const scaleOf = (index: number) => (cover(0.4, index).transform[2] as { scale: number }).scale;
  for (let index = 1; index <= LAST; index++) assert.ok(scaleOf(index) < scaleOf(index - 1));
  assert.deepEqual(
    [cover(0.999, 0).opacity, cover(1, 0).opacity],
    [1, 0],
    "the row's own cover takes over in a full card",
  );
  assert.deepEqual(cover(1, LAST).transform, [
    { translateX: 12 },
    { translateY: 236 },
    { scale: 1 },
  ]);
});

test("a row shows only once its cover has landed on it, and all of them by the end", () => {
  for (let index = 0; index <= LAST; index++) {
    const landed = 0.47 + 0.0625 * index;
    assert.equal(hourRowAt(landed, index), 0);
    assert.equal(hourCoverAt(landed, index, { x: 0, y: 0 }, 12, 12).transform[2]?.scale, 1);
    assert.equal(hourRowAt(1, index), 1);
  }
});

test("the page scrolls by what the chrome hides of the card, and not when it is in view", () => {
  const view = { ceiling: 100, floor: 600 };
  assert.equal(hourCardScroll({ bottom: 600, row: 300 }, view), 0);
  assert.equal(hourCardScroll({ bottom: 740, row: 300 }, view), 140);
});

test("a card too tall for the page keeps the row of its square under the header", () => {
  const view = { ceiling: 100, floor: 600 };
  assert.equal(hourCardScroll({ bottom: 900, row: 300 }, view), 200);
  assert.equal(hourCardScroll({ bottom: 900, row: 80 }, view), 0);
});
