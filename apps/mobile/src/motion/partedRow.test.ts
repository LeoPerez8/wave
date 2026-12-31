import assert from "node:assert/strict";
import { test } from "node:test";

import { partedRow } from "./partedRow.ts";

const at = (progress: number, side: -1 | 1) => {
  const { opacity, transform } = partedRow(progress, side);
  return { opacity, moved: transform[0]!.translateY };
};

test("rows part away from the one flying, and are gone while the list can still be seen", () => {
  assert.deepEqual(at(0, 1), { opacity: 1, moved: 0 });
  assert.ok(at(0.05, -1).moved < 0 && at(0.05, 1).moved > 0);
  assert.equal(at(0.25, 1).opacity, 0);
  assert.deepEqual(at(1, -1), at(0.25, -1));
});

test("on the way back they return along the same path", () => {
  const steps = [0.25, 0.2, 0.1, 0].map((progress) => at(progress, 1).opacity);
  assert.deepEqual(
    steps,
    steps.toSorted((one, other) => one - other),
  );
  assert.equal(steps.at(-1), 1);
});
