import assert from "node:assert/strict";
import { test } from "node:test";

import { scrubLift, scrubDecay } from "./scrubMotion.ts";

test("a faster drag lifts the wave more in either direction, with a limit", () => {
  assert.equal(scrubLift(0, false), 0);
  assert.equal(scrubLift(425, false), 3.35);
  assert.equal(scrubLift(-850, false), 6.7);
  assert.equal(scrubLift(2000, false), 6.7);
  assert.equal(scrubLift(2000, true), 0);
});

test("release settles quickly at first and eases back to rest", () => {
  assert.equal(scrubDecay(0), 0);
  assert.ok(scrubDecay(0.2) > 0.7);
  assert.ok(scrubDecay(0.5) < 1);
  assert.equal(scrubDecay(1), 1);
});
