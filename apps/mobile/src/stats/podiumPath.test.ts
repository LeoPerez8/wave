import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs } from "../perf/renderHarness.ts";

const [{ podiumBarAt, podiumDropAt }] = await loadWithStubs<[typeof import("./podiumPath.ts")]>(
  [import.meta.resolve("./podiumPath.ts")],
  {},
);

const bar = { left: 137, top: 300, width: 110, height: 218 };
const light = { left: 0, top: 0, width: 384, height: 118 };
const at = (progress: number) => podiumBarAt(progress, bar, light, 8);

test("the tapped bar leaves from its own box and becomes the top of the page, whose light then goes", () => {
  assert.deepEqual(at(0), {
    ...bar,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    opacity: 1,
  });
  const landed = at(0.7);
  assert.deepEqual(
    { left: landed.left, top: landed.top, width: landed.width, height: landed.height },
    light,
  );
  assert.ok(landed.opacity > 0.9, "it is still light when it gets there");
  assert.equal(at(1).opacity, 0);
});

test("the other bars sink one after the other, all gone while the light still covers the top", () => {
  assert.equal(podiumDropAt(0, 0), 0);
  assert.ok(podiumDropAt(0.2, 0) > podiumDropAt(0.2, 3));
  assert.equal(podiumDropAt(0.6, 3), 1);
});
