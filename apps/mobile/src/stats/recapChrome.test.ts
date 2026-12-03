import assert from "node:assert/strict";
import { test } from "node:test";

import { recapChromeHidden } from "./recapChrome.ts";

test("a hold hides the Recap chrome", () => {
  assert.equal(recapChromeHidden({ held: true, dragging: false }), true);
});

test("a downward drag hides the Recap chrome independently of pause state", () => {
  assert.equal(recapChromeHidden({ held: false, dragging: true }), true);
});

test("the chrome returns when neither a hold nor a drag is active", () => {
  assert.equal(recapChromeHidden({ held: false, dragging: false }), false);
});
