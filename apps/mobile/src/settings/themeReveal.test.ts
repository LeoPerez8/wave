import assert from "node:assert/strict";
import test from "node:test";

import {
  rememberThemeRevealOrigin,
  shouldRevealTheme,
  takeThemeRevealOrigin,
  themeRevealRadius,
} from "./themeReveal.ts";

test("theme reveal starts at the pressed swatch and consumes its origin once", () => {
  rememberThemeRevealOrigin(24, 80, 500);
  assert.deepEqual(takeThemeRevealOrigin(700), { x: 24, y: 80 });
  assert.equal(takeThemeRevealOrigin(700), null);
});

test("theme reveal ignores missing, invalid, stale and future press geometry", () => {
  rememberThemeRevealOrigin(Number.NaN, 20, 500);
  assert.equal(takeThemeRevealOrigin(500), null);
  rememberThemeRevealOrigin(20, 30, 500);
  assert.equal(takeThemeRevealOrigin(1_500), null);
  rememberThemeRevealOrigin(20, 30, 500);
  assert.equal(takeThemeRevealOrigin(499), null);
});

test("theme reveal radius reaches the farthest window corner from an off-centre swatch", () => {
  assert.equal(themeRevealRadius(20, 30, 400, 800), 859);
  assert.equal(themeRevealRadius(200, 400, 400, 800), 448);
});

test("theme reveal falls back to the applied theme for a missing source or reduced motion", () => {
  assert.equal(shouldRevealTheme(null, 320), false);
  assert.equal(shouldRevealTheme({ x: 24, y: 80 }, 0), false);
  assert.equal(shouldRevealTheme({ x: 24, y: 80 }, 320), true);
});
