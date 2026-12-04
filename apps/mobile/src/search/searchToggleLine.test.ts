import assert from "node:assert/strict";
import { test } from "node:test";

import { searchToggleLine } from "./searchToggleLine.ts";

test("the Library | Online toggle sits beside Search's field while its labels fit there", () => {
  assert.equal(searchToggleLine("labelled"), "beside");
});

test("where its labels don't fit beside the field, the toggle takes its own line, labelled", () => {
  // Never the globe alone: Search's toggle looks like every other segmented control (#1682).
  assert.equal(searchToggleLine("icons"), "below");
});

test("nothing is placed until the row and the toggle are measured", () => {
  assert.equal(searchToggleLine(null), null);
});
