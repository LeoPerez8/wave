import assert from "node:assert/strict";
import { test } from "node:test";

import { barAt, BARS, pillAt } from "./growth.ts";

const places = {
  glyph: { left: 324, top: 100, right: 348, bottom: 124 },
  field: { left: 24, top: 88, right: 360, bottom: 136 },
  wave: { left: 40, top: 400, right: 344, bottom: 414 },
};
const bars = (progress: number) =>
  Array.from({ length: BARS }, (_, n) => barAt(n, progress, places, 700));

test("the bars leave as the button's five and nothing else", () => {
  const shown = bars(0).filter(({ opacity }) => opacity > 0);
  assert.deepEqual(
    shown.map(({ x, y, height }) => [x, y, height]),
    [
      [328, 112, 4],
      [332, 112, 12],
      [336, 112, 18],
      [340, 112, 10],
      [344, 112, 4],
    ],
  );
});

test("they listen along the whole field before going down", () => {
  const listening = bars(0.35);
  assert.deepEqual([listening[0]!.x, listening.at(-1)!.x], [44, 340]);
  assert.ok(listening.every(({ y, opacity }) => y === 112 && opacity === 1));
  assert.notEqual(barAt(3, 0.35, places, 700).height, barAt(3, 0.35, places, 800).height);
});

test("they land across the card's wave, no taller than it, and give way to it", () => {
  const landed = bars(0.86);
  assert.deepEqual([landed[0]!.x, landed.at(-1)!.x], [40, 344]);
  assert.ok(landed.every(({ y, height }) => y === 407 && height <= 14));
  assert.ok(bars(1).every(({ opacity }) => opacity === 0));
});

test("the pill grows from the button's place to the field's, then goes as the card forms", () => {
  assert.deepEqual(pillAt(0, places), { left: 312, top: 88, width: 48, height: 48, opacity: 0 });
  assert.deepEqual(pillAt(0.35, places), { left: 24, top: 88, width: 336, height: 48, opacity: 1 });
  assert.equal(pillAt(0.85, places).opacity, 0);
});
