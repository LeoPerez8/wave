import assert from "node:assert/strict";
import { test } from "node:test";

import { compactRowHeight, grid, lyricRowHeight, songRowHeight, twoLineRowHeight } from "./grid.ts";

test("a one-line row is 48 dp while its title, a download's line and its bar fit", () => {
  assert.equal(songRowHeight(true, 1), grid.lineRow);
  assert.equal(songRowHeight(true, 0.85), grid.lineRow);
});

test("a one-line row takes two-line height once larger text no longer fits 48 dp", () => {
  assert.equal(songRowHeight(true, 1.3), twoLineRowHeight(1.3));
  assert.equal(songRowHeight(true, 2), twoLineRowHeight(2));
});

test("a two-line row keeps 12 dp around its title and credit at every font scale (#2637)", () => {
  assert.equal(twoLineRowHeight(0.85), grid.row);
  assert.equal(twoLineRowHeight(1), grid.row);
  assert.equal(twoLineRowHeight(1.3), 70);
  assert.equal(twoLineRowHeight(2), 100);
  // Android hands over the scale as a 32-bit float.
  assert.equal(twoLineRowHeight(Math.fround(1.3)), 70);
  for (const scale of [0.85, 1, 1.3, 2])
    assert.equal(songRowHeight(false, scale), twoLineRowHeight(scale));
});

test("a lyric result row is 72 dp at font scale 1 and below", () => {
  assert.equal(lyricRowHeight(1), 72);
  assert.equal(lyricRowHeight(0.85), 72);
});

test("a lyric result row grows with its title and two footnote lines at larger text (#2400)", () => {
  // Title 22 and two 18 dp lines are 58 dp at scale 1 and 75.4 at 1.3, which 72 dp clipped.
  assert.equal(lyricRowHeight(1.3), 90);
  assert.equal(lyricRowHeight(2), 130);
  for (const scale of [1.3, 2]) assert.ok(lyricRowHeight(scale) - (22 + 18 * 2) * scale >= 14);
});

test("a compact row is 56dp up to font 1.3, then grows with its two lines and a download's bar", () => {
  for (const scale of [0.85, 1, 1.3]) assert.equal(compactRowHeight(scale), 56);
  assert.equal(compactRowHeight(1.5), 63);
  assert.equal(compactRowHeight(2), 82);
});
