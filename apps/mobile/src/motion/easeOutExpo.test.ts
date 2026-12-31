import assert from "node:assert/strict";
import { test } from "node:test";

import { easeOutExpo } from "./easeOutExpo.ts";

test("a frame stamped before its motion began shows the start, never what lies before it", () => {
  for (const early of [-0.0125, -0.1, -1]) assert.equal(easeOutExpo(early), 0);
  assert.equal(easeOutExpo(0), 0);
  assert.ok(Math.abs(easeOutExpo(0.1) - 0.5) < 1e-9);
  assert.ok(easeOutExpo(1) > 0.999 && easeOutExpo(1) <= 1);
});
