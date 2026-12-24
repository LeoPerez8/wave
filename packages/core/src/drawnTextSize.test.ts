import assert from "node:assert/strict";
import { test } from "node:test";

import { drawnTextScale, drawnTextSize, keptLineHeight } from "./index.ts";

/** Android 15's own curve at font scale 2.0 (`FontScaleConverterFactory`), at each whole sp. */
const POINTS = [
  [0, 0],
  [8, 16],
  [10, 20],
  [12, 24],
  [14, 26],
  [18, 30],
  [20, 34],
  [24, 36],
  [30, 38],
  [100, 100],
] as const;
const AT_2 = Array.from({ length: 101 }, (_, sp) => {
  const next = Math.max(
    1,
    POINTS.findIndex(([size]) => size >= sp),
  );
  const [fromSp, fromDp] = POINTS[next - 1]!;
  const [toSp, toDp] = POINTS[next]!;
  return fromDp + ((sp - fromSp) / (toSp - fromSp)) * (toDp - fromDp);
});

/** Inter's ascender to its descender, in em: a line this tall cuts no letter. */
const INTER = 1.21;

test("big text draws at the phone's own size, not the font scale's", () => {
  assert.equal(drawnTextSize(AT_2, 12), 24);
  assert.equal(drawnTextSize(AT_2, 16), 28);
  assert.equal(drawnTextSize(AT_2, 20), 34);
  assert.equal(drawnTextScale(AT_2, 16), 1.75);
});

test("a phone that enlarges every size alike multiplies", () => {
  assert.equal(drawnTextSize([0, 1.5], 16), 24);
  assert.equal(drawnTextSize([0, 1.5], 0.5), 0.75);
});

test("a title's line keeps its proportion to its letters at 2.0, where its own size cuts them", () => {
  // Title 3's 26 sp line alone draws at 36.7 dp around 34 dp letters.
  assert.ok(drawnTextSize(AT_2, 26) < 34 * INTER);
  for (const [fontSize, lineHeight] of [
    [20, 26],
    [22, 28],
    [26, 32],
    [28, 34],
  ] as const) {
    const line = drawnTextSize(AT_2, keptLineHeight(AT_2, { fontSize, lineHeight }));
    const letters = drawnTextSize(AT_2, fontSize);
    assert.ok(Math.abs(line / letters - lineHeight / fontSize) < 1e-9, `${fontSize}`);
    assert.ok(line >= letters * INTER, `${fontSize}`);
  }
});

test("a line height stays as it is where every size grows alike, and never shrinks", () => {
  for (const sizes of [
    [0, 0.85],
    [0, 1],
    [0, 2],
  ])
    assert.ok(Math.abs(keptLineHeight(sizes, { fontSize: 20, lineHeight: 26 }) - 26) < 1e-9);
  assert.ok(keptLineHeight(AT_2, { fontSize: 13, lineHeight: 18 }) >= 18);
});
