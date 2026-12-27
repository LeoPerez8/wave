import assert from "node:assert/strict";
import { test } from "node:test";
import { portraitColour } from "./djPortraitColour.ts";

test("the first DJ photo supplies a solid average colour, with no second image", () => {
  assert.equal(portraitColour("00HmPj"), "#996633");
  assert.equal(portraitColour("000000"), "#000000");
  assert.equal(portraitColour(null), null);
  assert.equal(portraitColour(""), null);
});
