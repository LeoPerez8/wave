import assert from "node:assert/strict";
import { test } from "node:test";

import { canvasFailure } from "./canvasErrors.ts";

test("a boot or render error stops the frame", () => {
  const error = new Error("Could not migrate Library");
  assert.equal(canvasFailure(error), error);
  assert.equal(canvasFailure("Script error."), "Script error.");
});

test("the browser's ResizeObserver loop notice is no failure: it delivers the rest next frame", () => {
  // Chrome's wording, then Firefox's and older Chrome's.
  assert.equal(
    canvasFailure("ResizeObserver loop completed with undelivered notifications."),
    null,
  );
  assert.equal(canvasFailure("ResizeObserver loop limit exceeded"), null);
});
