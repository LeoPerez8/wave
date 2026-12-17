import assert from "node:assert/strict";
import { test } from "node:test";

import { grid, songRowHeight } from "./grid.ts";

test("a one-line row is 48 dp while its title, a download's line and its bar fit", () => {
  assert.equal(songRowHeight(true, 1), grid.lineRow);
  assert.equal(songRowHeight(true, 0.85), grid.lineRow);
});

test("a one-line row takes two-line height once larger text no longer fits 48 dp", () => {
  assert.equal(songRowHeight(true, 1.3), grid.row);
  assert.equal(songRowHeight(true, 2), grid.row);
});

test("a two-line row keeps its height at every font scale", () => {
  for (const scale of [0.85, 1, 1.3, 2]) assert.equal(songRowHeight(false, scale), grid.row);
});
