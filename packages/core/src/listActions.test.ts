import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { shuffleLabelForm } from "./index.ts";

// Widths in dp as a line measures them: Play 120 ("Reproduzir"), Shuffle with
// "Aleatório equilibrado" 196, 32 between them.
const room = { line: 364, gap: 32, play: 120, shuffle: 196 };

describe("shuffleLabelForm", () => {
  test("with room beside Play, Shuffle says the chosen shuffle's name", () => {
    // 120 + 32 + 196 = 348
    assert.equal(shuffleLabelForm({ ...room, line: 348 }), "named");
  });

  test("a dp short of that, it says plain Shuffle instead of being cut", () => {
    assert.equal(shuffleLabelForm({ ...room, line: 347 }), "plain");
  });

  test("large system text widens both actions, and the name goes", () => {
    // The same line at 1.3x text: 150 + 32 + 250 = 432.
    assert.equal(shuffleLabelForm({ line: 364, gap: 32, play: 150, shuffle: 250 }), "plain");
  });

  test("until the line and both actions are measured, neither form is guessed", () => {
    assert.equal(shuffleLabelForm({ ...room, line: undefined }), null);
    assert.equal(shuffleLabelForm({ ...room, play: undefined }), null);
    assert.equal(shuffleLabelForm({ ...room, shuffle: undefined }), null);
  });

  test("layout's rounding of a width that fits doesn't drop the name", () => {
    assert.equal(shuffleLabelForm({ ...room, line: 347.7 }), "named");
  });
});
