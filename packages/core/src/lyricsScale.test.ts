import { test } from "node:test";
import assert from "node:assert/strict";
import { lyricsScale, readLyricsScale, storedLyricsScale } from "./index.ts";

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
