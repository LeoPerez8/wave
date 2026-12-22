import assert from "node:assert/strict";
import { test } from "node:test";

import {
  compactRowHeight,
  favoriteRowHeight,
  grid,
  lyricRowHeight,
  partyRowHeight,
  songRowHeight,
} from "./grid.ts";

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

test("request rows fit two scaled lines and keep their spacing at 1.3 and above", () => {
  assert.equal(partyRowHeight(1), 56);
  assert.ok(partyRowHeight(1.3) >= Math.ceil(22 * 2 * 1.3) + 12);
  assert.equal(partyRowHeight(2), 100);
});

test("Favorites keeps 12 dp around the title and credit at larger text (#2455)", () => {
  assert.equal(favoriteRowHeight(0.85), 56);
  assert.equal(favoriteRowHeight(1), 56);
  assert.equal(favoriteRowHeight(1.3), 70);
  assert.equal(favoriteRowHeight(2), 100);
});

test("a compact row is 56dp up to font 1.3, then grows with its two lines and a download's bar", () => {
  for (const scale of [0.85, 1, 1.3]) assert.equal(compactRowHeight(scale), 56);
  assert.equal(compactRowHeight(1.5), 63);
  assert.equal(compactRowHeight(2), 82);
});
