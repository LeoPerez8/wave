import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A family's bar splits into the bars of its genres. Both ends come from the rows' fixed sizes, so
// the segments leave on the tap, before the genres' rows exist.

const [bars] = await loadWithStubs<[typeof import("./genreBars.ts")]>(
  [import.meta.resolve("./genreBars.ts")],
  {
    "./grid": stubModule("export const CELL = 8, FOOTNOTE_LINE = 18, SUBHEADLINE_LINE = 20;"),
  },
);
const row = { left: 24, top: 200, right: 324, bottom: 270 };
const songs = (...counts: number[]) => counts.map((trackCount) => ({ trackCount }));

test("a family's segments share its bar by their songs, a gap apart", () => {
  const segments = bars.familySegments({
    row,
    genres: songs(60, 30, 10),
    share: 0.5,
    fontScale: 1,
  });
  // A 150 dp bar with two gaps of 2 dp, 10 dp over the closed row's foot.
  assert.deepEqual(
    segments.map(({ rect: { left, right } }) =>
      [left, right].map((edge) => Math.round(edge * 10) / 10),
    ),
    [
      [24, 111.6],
      [113.6, 157.4],
      [159.4, 174],
    ],
  );
  assert.ok(segments.every(({ rect: { top, bottom } }) => top === 256 && bottom === 260));
});

test("each segment has its genre's bar to go to, under Play and Shuffle and stepped in", () => {
  const places = bars.familyGenreBars({ row, genres: songs(60, 30), fontScale: 1 });
  // The open row is 52 dp, Play and Shuffle 54, each genre 55 with 12 under its bar.
  assert.deepEqual(places, [
    { left: 48, top: 348, right: 324, bottom: 349 },
    { left: 48, top: 403, right: 186, bottom: 404 },
  ]);
});

test("the last segment stands for every genre after the third, and goes to the fourth", () => {
  const genres = songs(50, 20, 10, 5, 5, 5, 5);
  const family = { row, genres, share: 1, fontScale: 1 };
  assert.equal(bars.familySegments(family).length, 4);
  assert.equal(bars.familyGenreBars(family).length, 4);
});

test("a genre with next to no songs still has a segment to see", () => {
  const segments = bars.familySegments({ row, genres: songs(5000, 1), share: 1, fontScale: 1 });
  assert.equal(segments[1]!.rect.right - segments[1]!.rect.left, 1);
});

test("the segments leave one after the other, all down before the split ends", () => {
  const windows = [0, 1, 2, 3, 9].map(bars.splitWindows);
  for (const [index, { bar, row: text }] of windows.entries()) {
    assert.ok(bar[1] <= 1 && text[1] <= 1);
    assert.ok(text[0] >= bar[0], "a genre's name comes after its bar has left");
    if (index > 0) assert.ok(bar[0] >= windows[index - 1]!.bar[0]);
  }
});
