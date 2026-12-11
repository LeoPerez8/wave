import assert from "node:assert/strict";
import { test } from "node:test";

import { HEADER_TITLE_SHRINK_DISTANCE, headerTitleScale } from "./index.ts";

const smallest = 16 / 26;

test("the title is full size where the list opens", () => {
  assert.equal(headerTitleScale({ scroll: 0, start: 0, smallest }), 1);
});

test("pulling the list above where it opens keeps the title full size", () => {
  assert.equal(headerTitleScale({ scroll: 10, start: 56, smallest }), 1);
});

test("the title shrinks in proportion to the scroll past where the list opens", () => {
  const half = headerTitleScale({
    scroll: 56 + HEADER_TITLE_SHRINK_DISTANCE / 2,
    start: 56,
    smallest,
  });
  assert.ok(Math.abs(half - (1 + smallest) / 2) < 1e-9);
});

test("the title stops at the compact title's size", () => {
  assert.equal(
    headerTitleScale({ scroll: HEADER_TITLE_SHRINK_DISTANCE, start: 0, smallest }),
    smallest,
  );
  assert.equal(headerTitleScale({ scroll: 5000, start: 0, smallest }), smallest);
});
