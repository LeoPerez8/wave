import assert from "node:assert/strict";
import { test } from "node:test";

import { withLeavingRows } from "./index.ts";

const same = (id: number): number => id;
const leaving = (row: number, ...above: number[]) => ({ row, above });

test("a leaving row keeps its place, also at the top and at the end", () => {
  assert.deepEqual(withLeavingRows([1, 3], [leaving(2, 1)], same), [1, 2, 3]);
  assert.deepEqual(withLeavingRows([2, 3], [leaving(1)], same), [1, 2, 3]);
  assert.deepEqual(withLeavingRows([1, 2], [leaving(3, 1, 2)], same), [1, 2, 3]);
  assert.deepEqual(withLeavingRows([], [leaving(1)], same), [1]);
});

test("neighbours leaving together keep their order, whichever left first", () => {
  assert.deepEqual(withLeavingRows([1, 4], [leaving(2, 1), leaving(3, 1, 2)], same), [1, 2, 3, 4]);
  assert.deepEqual(withLeavingRows([1, 4], [leaving(3, 1, 2), leaving(2, 1)], same), [1, 2, 3, 4]);
});

test("a row above that is gone passes the place to the one before it", () => {
  assert.deepEqual(withLeavingRows([1, 4], [leaving(3, 1, 2)], same), [1, 3, 4]);
});

test("a row that came back is shown once, and nothing leaving gives the list itself", () => {
  const rows = [1, 2];
  assert.deepEqual(withLeavingRows(rows, [leaving(2, 1)], same), rows);
  assert.equal(withLeavingRows(rows, [], same), rows);
});
