import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs } from "../perf/renderHarness.ts";

const [{ dayAt, historyShownAt }] = await loadWithStubs<[typeof import("./dayPath.ts")]>(
  [import.meta.resolve("./dayPath.ts")],
  {},
);
const square = { left: 120, top: 400, right: 130, bottom: 410 };

test("the day covers the whole window before History shows under it", () => {
  assert.deepEqual(dayAt(0, square, 384, 832), {
    left: 120,
    top: 400,
    width: 10,
    height: 10,
    borderRadius: 2,
    opacity: 1,
  });
  const whole = dayAt(0.55, square, 384, 832);
  assert.deepEqual([whole.left, whole.top, whole.width, whole.height], [0, 0, 384, 832]);
  assert.equal(whole.opacity, 1);
  assert.equal(historyShownAt(0.55), 0);
  assert.equal(dayAt(1, square, 384, 832).opacity, 0);
  assert.equal(historyShownAt(1), 1);
});
