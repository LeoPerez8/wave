import assert from "node:assert/strict";
import { test } from "node:test";

import { textScale } from "./textScale.ts";

test("text takes the canvas's font scale by default", () => {
  assert.equal(textScale(1.3, {}), 1.3);
});

test("text that opts out of font scaling stays at its size", () => {
  assert.equal(textScale(1.3, { allowFontScaling: false }), 1);
});

test("maxFontSizeMultiplier caps a larger font scale", () => {
  assert.equal(textScale(1.3, { maxFontSizeMultiplier: 1.2 }), 1.2);
  assert.equal(textScale(0.85, { maxFontSizeMultiplier: 1.2 }), 0.85);
});

test("a maxFontSizeMultiplier of 0, or below 1, sets no cap, as on Android", () => {
  assert.equal(textScale(2, { maxFontSizeMultiplier: 0 }), 2);
  assert.equal(textScale(2, { maxFontSizeMultiplier: 0.5 }), 2);
});
