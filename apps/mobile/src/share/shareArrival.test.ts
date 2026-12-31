import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs } from "../perf/renderHarness.ts";

const [{ destinationAt, groundAt, groundStart }] = await loadWithStubs<
  [typeof import("./shareArrival.ts")]
>([import.meta.resolve("./shareArrival.ts")], {});

const COVER = { left: 24, top: 128, right: 360, bottom: 464 };
const STORY = { left: 48, top: 120, right: 336, bottom: 632 };

/** Where the ground's edges are drawn, scaled about its centre. */
const edges = (progress: number) => {
  const { x, y, scaleX, scaleY } = groundAt(progress, groundStart(COVER, STORY));
  const centre = { x: (STORY.left + STORY.right) / 2 + x, y: (STORY.top + STORY.bottom) / 2 + y };
  const half = {
    x: ((STORY.right - STORY.left) * scaleX) / 2,
    y: ((STORY.bottom - STORY.top) * scaleY) / 2,
  };
  return [centre.x - half.x, centre.y - half.y, centre.x + half.x, centre.y + half.y].map(
    Math.round,
  );
};

test("the Story grows from behind the player's cover to its own place", () => {
  assert.deepEqual(edges(0), [42, 146, 342, 446]);
  assert.equal(groundAt(0, null).opacity, 0);
  assert.deepEqual(edges(1), [48, 120, 336, 632]);
  assert.equal(groundAt(1, null).opacity, 1);
});

test("without the cover's place, the Story fades in where it stands", () => {
  const { x, y, scaleX, scaleY } = groundAt(0.5, null);
  assert.deepEqual([x, y, scaleX, scaleY], [0, 0, 1, 1]);
});

test("destinations rise one after another and all of them arrive", () => {
  const middle = [0, 1, 2, 3].map((index) => destinationAt(0.6, index).opacity);
  assert.deepEqual(
    middle.toSorted((a, b) => b - a),
    middle,
  );
  assert.ok(middle[0]! > middle[3]!);
  for (const index of [0, 3, 6]) {
    assert.deepEqual(destinationAt(0, index), { opacity: 0, y: 36 });
    assert.deepEqual(destinationAt(1, index), { opacity: 1, y: 0 });
  }
});
