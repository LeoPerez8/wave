import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs } from "../perf/renderHarness.ts";

const [{ recapCardAt, recapArtScale, recapPosterShownAt }] = await loadWithStubs<
  [typeof import("./recapPath.ts")]
>([import.meta.resolve("./recapPath.ts")], {});
const card = { left: 24, top: 120, right: 360, bottom: 312 };
const poster = { left: 12, top: 80, right: 372, bottom: 720 };

test("the card leaves whole from its place and stands on the poster once that shows", () => {
  const start = recapCardAt(0, card, poster, 20);
  assert.deepEqual(start, {
    left: 24,
    top: 120,
    width: 336,
    height: 192,
    borderRadius: 20,
    opacity: 1,
  });
  assert.equal(recapArtScale(start, card), 1);
  const landed = recapCardAt(0.8, card, poster, 20);
  assert.deepEqual([landed.left, landed.top, landed.width, landed.height], [12, 80, 360, 640]);
  assert.equal(landed.opacity, 0);
  assert.equal(recapPosterShownAt(0.8), 1);
});

test("the art covers a box taller than the card without stretching", () => {
  assert.equal(recapArtScale({ width: 336, height: 384 }, card), 2);
});
