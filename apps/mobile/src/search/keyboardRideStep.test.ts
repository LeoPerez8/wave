import assert from "node:assert/strict";
import { test } from "node:test";

import type { KeyboardPhase } from "../chrome/searchKeyboard.ts";
import { ridesKeyboard } from "./keyboardRideStep.ts";

// Search's field and filter pills ride the keyboard the field raised (#1946), and only that one:
// a card's field on Search (New Playlist, from Add to Playlist) raises its own over a dimmed app.

/** Whether the field rides after each of [steps], starting closed and not riding. */
const ride = (steps: readonly (readonly [KeyboardPhase, boolean])[]): boolean[] => {
  let riding = false;
  return steps.map(([phase, focused]) => (riding = ridesKeyboard(phase, focused, riding)));
};

test("the keyboard the field raises is ridden up, open, and back down", () => {
  assert.deepEqual(
    ride([
      ["opening", true],
      ["open", true],
      ["closing", true],
      ["closed", true],
    ]),
    [true, true, true, false],
  );
});

test("a keyboard raised while the field hasn't focus isn't ridden", () => {
  assert.deepEqual(
    ride([
      ["opening", false],
      ["open", false],
      ["closing", false],
      ["closed", false],
    ]),
    [false, false, false, false],
  );
});

test("the field losing focus as its keyboard goes down still rides it down", () => {
  assert.deepEqual(
    ride([
      ["open", true],
      ["closing", true],
      ["closing", false],
      ["closed", false],
    ]),
    [true, true, true, false],
  );
});

test("another field taking focus with the keyboard up stops the ride", () => {
  assert.deepEqual(
    ride([
      ["open", true],
      ["open", false],
    ]),
    [true, false],
  );
});

test("the field taking focus with the keyboard already up rides it", () => {
  assert.deepEqual(
    ride([
      ["open", false],
      ["open", true],
    ]),
    [false, true],
  );
});
