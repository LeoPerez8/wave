import assert from "node:assert/strict";
import { test } from "node:test";

import { recapChromeHidden } from "./recapChrome.ts";

test("a hold hides the Recap chrome", () => {
  assert.equal(recapChromeHidden({ held: true, sharing: false, readerPaused: false }), true);
});

test("Share and screen-reader pauses keep the Recap chrome visible", () => {
  assert.equal(recapChromeHidden({ held: false, sharing: true, readerPaused: false }), false);
  assert.equal(recapChromeHidden({ held: false, sharing: false, readerPaused: true }), false);
});

test("sharing and screen-reader pauses don't override an active hold", () => {
  assert.equal(recapChromeHidden({ held: true, sharing: true, readerPaused: true }), true);
});
