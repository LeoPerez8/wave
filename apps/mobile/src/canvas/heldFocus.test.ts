import assert from "node:assert/strict";
import { test } from "node:test";

import { holdFieldFocus } from "./heldFocus.ts";

// The canvas's simulated keyboard belongs to the field that raised it. On the
// phone, a tap on a button (the first-run notice's OK) leaves a TextInput
// focused; in the browser a press hands focus to what was pressed, which
// would drop Search's field from the keyboard it rides.

const FIELD = { field: true };
const BUTTON = { field: false };
const isField = (target: unknown): boolean => target === FIELD;

/** Presses [on] in [page]; whether the browser would move the focus. */
const press = (page: EventTarget, on: object): boolean => {
  const event = new Event("mousedown", { cancelable: true });
  Object.defineProperty(event, "target", { value: on });
  return page.dispatchEvent(event);
};

test("a press on a button leaves the field its focus", () => {
  const page = new EventTarget();
  holdFieldFocus(page, isField);
  assert.equal(press(page, BUTTON), false);
});

test("a press on another field takes the focus, as on the phone", () => {
  const page = new EventTarget();
  holdFieldFocus(page, isField);
  assert.equal(press(page, FIELD), true);
});

test("once let go, a press moves the focus again", () => {
  const page = new EventTarget();
  const release = holdFieldFocus(page, isField);
  release();
  assert.equal(press(page, BUTTON), true);
});
