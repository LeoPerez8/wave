import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs } from "../perf/renderHarness.ts";

const [{ queueRowAt, queueRowPart }] = await loadWithStubs<[typeof import("./queueTouch.ts")]>(
  [import.meta.resolve("./queueTouch.ts")],
  {},
);

// History's head and song, the sticky heading, two songs.
const rows = ["head", "played", "bar", "a", "b"];
const heightOf = (row: string) => (row === "head" || row === "bar" ? 64 : 56);
const at = (scroll: number, y: number) =>
  queueRowAt(rows, heightOf, { scroll, bar: 2, barHeight: 64 }, y);

test("a height of the list tells its row, under the heading that sticks", () => {
  assert.deepEqual([at(120, 63), at(120, 64), at(120, 119), at(120, 120)], [null, "a", "a", "b"]);
  assert.equal(at(120, 176), null, "past the end");
  assert.deepEqual(
    [at(64, 0), at(64, 55), at(64, 56), at(64, 120)],
    ["played", "played", null, "a"],
  );
  assert.deepEqual([at(200, 40), at(200, 64)], [null, "b"], "none through the heading");
});

test("a row ends in its X and its handle", () => {
  assert.deepEqual(
    [263, 264, 311, 312].map((x) => queueRowPart(x, 360)),
    ["row", "remove", "remove", "handle"],
  );
});
