import { test } from "node:test";
import assert from "node:assert/strict";
import {
  lyricsPinchScroll,
  lyricsScale,
  lyricsScalePercent,
  readLyricsScale,
  storedLyricsScale,
} from "./index.ts";

/** The scales a pinch reaches from [start] through [raws], and how many haptics fired. */
const pinch = (start: number, ...raws: readonly number[]) => {
  let scale = start;
  let haptics = 0;
  for (const raw of raws) {
    const step = lyricsScale(scale, raw);
    scale = step.scale;
    if (step.haptic) haptics += 1;
  }
  return { scale, haptics };
};

test("a pinch sizes the lyrics between 70% and 200%", () => {
  assert.equal(lyricsScale(1, 1.4).scale, 1.4);
  assert.equal(lyricsScale(1, 0.5).scale, 0.7);
  assert.equal(lyricsScale(1, 3).scale, 2);
});

test("a haptic fires once on reaching 200%, however far the fingers go past it", () => {
  assert.deepEqual(pinch(1.5, 1.8, 2.1, 2.4, 2.6), { scale: 2, haptics: 1 });
});

test("a haptic fires once on reaching 70%, and again on coming back to it", () => {
  assert.deepEqual(pinch(0.9, 0.7, 0.6, 0.5), { scale: 0.7, haptics: 1 });
  assert.deepEqual(pinch(0.9, 0.6, 0.8, 0.65), { scale: 0.7, haptics: 2 });
});

test("a haptic fires each time the scale passes 100%, either way", () => {
  assert.deepEqual(pinch(0.8, 0.95, 1.05, 1.2), { scale: 1.2, haptics: 1 });
  assert.deepEqual(pinch(1.3, 1.1, 0.9, 1.1, 0.9), { scale: 0.9, haptics: 3 });
});

test("landing on 100% fires once, and leaving it doesn't fire again", () => {
  assert.deepEqual(pinch(0.9, 1, 1, 1.1), { scale: 1.1, haptics: 1 });
});

test("a pinch starting at the normal size doesn't fire on leaving it", () => {
  assert.deepEqual(pinch(1, 1.1), { scale: 1.1, haptics: 0 });
  assert.deepEqual(pinch(1, 0.9), { scale: 0.9, haptics: 0 });
});

test("a fresh install shows lyrics at the normal size", () => {
  assert.equal(readLyricsScale(null), 1);
});

test("the size reads back as it was kept, on the range", () => {
  assert.equal(readLyricsScale(storedLyricsScale(1.37)), 1.37);
  assert.equal(readLyricsScale("5"), 2);
  assert.equal(readLyricsScale("0.1"), 0.7);
  assert.equal(readLyricsScale("big"), 1);
});

test("the normal size keeps nothing, so it syncs as unset", () => {
  assert.equal(storedLyricsScale(1), null);
  assert.equal(storedLyricsScale(1.0004), null);
});

// A pinch holds the sung line still (#1659): the lyrics scroll so it stays where it was.
// Lines rewrap as they grow, so a point's new place comes from where it's laid out now,
// only guessed from the scale while the layout lags the fingers.

const hold = { offset: 300, at: 600, linesAt: 100 };

test("held on a line that's laid out at the current size, the lyrics scroll by how far it moved", () => {
  // Rewrapped lines above it pushed it 400 px down, more than the scale alone would.
  assert.equal(lyricsPinchScroll(hold, { at: 1000, laidScale: 1.5, scale: 1.5 }), 700);
  assert.equal(lyricsPinchScroll(hold, { at: 450, laidScale: 0.8, scale: 0.8 }), 150);
});

test("while the layout lags the pinch, the line's place is guessed from the size it's laid out at", () => {
  // Laid out at 1.2 with its top 500 px below the first line; at 1.5 that's 625.
  assert.equal(lyricsPinchScroll(hold, { at: 600, laidScale: 1.2, scale: 1.5 }), 425);
});

test("a point above the lines (the About card, the notes) doesn't move with the size", () => {
  const above = { offset: 0, at: 60, linesAt: 100 };
  assert.equal(lyricsPinchScroll(above, { at: 60, laidScale: 1, scale: 2 }), 0);
});

test("the lyrics never scroll above their top", () => {
  assert.equal(lyricsPinchScroll(hold, { at: 200, laidScale: 0.7, scale: 0.7 }), 0);
});

test("the size shows as a percentage of normal, to the nearest 5%", () => {
  assert.equal(lyricsScalePercent(1), 100);
  assert.equal(lyricsScalePercent(1.23), 125);
  assert.equal(lyricsScalePercent(1.21), 120);
  assert.equal(lyricsScalePercent(0.98), 100);
  assert.equal(lyricsScalePercent(0.7), 70);
  assert.equal(lyricsScalePercent(2), 200);
});

test("the percentage stays on the 70% to 200% range", () => {
  assert.equal(lyricsScalePercent(0.5), 70);
  assert.equal(lyricsScalePercent(3), 200);
  assert.equal(lyricsScalePercent(Number.NaN), 100);
});
