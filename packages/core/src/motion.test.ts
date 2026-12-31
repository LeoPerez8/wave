import assert from "node:assert/strict";
import { test } from "node:test";

import { countsOn } from "./index.ts";

test("a number that moves on soon after its last change counts on", () => {
  assert.equal(countsOn("12 of 80", "13 of 80", 200), true);
  assert.equal(countsOn("999", "1.000", 200), true);
  assert.equal(countsOn("1,477 songs", "1,480 songs", 200), true);
});

test("a lone change, other words, or no text at all isn't counting", () => {
  assert.equal(countsOn("12", "13", 1000), false);
  assert.equal(countsOn("12", "13", Number.POSITIVE_INFINITY), false);
  assert.equal(countsOn("Downloading 98%", "Checking", 200), false);
  assert.equal(countsOn("12", "12", 200), false);
  assert.equal(countsOn(undefined, "12", 200), false);
});
