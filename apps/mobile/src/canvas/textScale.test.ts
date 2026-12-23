import assert from "node:assert/strict";
import { test } from "node:test";

import { canvasTextSizes, drawnText } from "./textScale.ts";

const BODY = { fontSize: 16, lineHeight: 22 };
const at = (fontScale: number) => canvasTextSizes(fontScale, 100);
const close = (value: number | undefined, wanted: number) =>
  assert.ok(Math.abs(value! - wanted) < 1e-6, `${value} is not ${wanted}`);

test("text grows with the canvas's font scale by Android's curve", () => {
  const drawn = drawnText(BODY, at(2), {});
  close(drawn.fontSize, 28);
  close(drawn.lineHeight, 35);
  close(drawnText({ fontSize: 20 }, at(2), {}).fontSize, 34);
  // Between two of Android's curves, halfway from 1.8's 30.8 to 2's 34.
  close(drawnText({ fontSize: 20 }, at(1.9), {}).fontSize, 32.4);
  close(drawnText(BODY, at(0.85), {}).fontSize, 13.6);
  close(drawnText(BODY, at(1), {}).fontSize, 16);
});

test("text that opts out of font scaling stays at its size", () => {
  assert.deepEqual(drawnText(BODY, at(1.3), { allowFontScaling: false }), BODY);
});

test("maxFontSizeMultiplier caps the letters and not their line, as on Android", () => {
  const drawn = drawnText({ fontSize: 10, lineHeight: 12 }, at(2), { maxFontSizeMultiplier: 1.2 });
  close(drawn.fontSize, 12);
  close(drawn.lineHeight, 24);
  close(drawnText(BODY, at(0.85), { maxFontSizeMultiplier: 1.2 }).fontSize, 13.6);
});

test("a maxFontSizeMultiplier of 0, or below 1, sets no cap, as on Android", () => {
  for (const maxFontSizeMultiplier of [0, 0.5])
    close(drawnText(BODY, at(2), { maxFontSizeMultiplier }).fontSize, 28);
});
