import assert from "node:assert/strict";
import { test } from "node:test";

import { playPausePath, playPausePolygons } from "./playerMotion.ts";

test("the play/pause morph starts as a play triangle and ends as two pause bars", () => {
  assert.deepEqual(playPausePolygons(0), ["12,6 24,13 24,35 12,42", "24,13 42,24 42,24 24,35"]);
  assert.deepEqual(playPausePolygons(1), ["11,7 19,7 19,41 11,41", "29,7 37,7 37,41 29,41"]);
});

test("an interrupted morph remains between its play and pause shapes", () => {
  const [left, right] = playPausePolygons(0.5);
  assert.equal(left, "11.5,6.5 21.5,10 21.5,38 11.5,41.5");
  assert.equal(right, "26.5,10 39.5,15.5 39.5,32.5 26.5,38");
});

test("the animated glyph is one path, so no seam shows where its two pieces meet", () => {
  assert.equal(playPausePath(0), "M12 6L24 13L24 35L12 42ZM24 13L42 24L42 24L24 35Z");
  assert.equal(playPausePath(1), "M11 7L19 7L19 41L11 41ZM29 7L37 7L37 41L29 41Z");
});
