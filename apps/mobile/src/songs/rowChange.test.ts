import assert from "node:assert/strict";
import { test } from "node:test";

import { changedAbove, rowChange } from "./rowChange.ts";

const change = (
  before: string,
  now: string,
  { sort = [], query = ["", ""] }: { sort?: string[]; query?: string[] } = {},
) =>
  rowChange(
    { rows: [...before], sort: sort[0], query: query[0]! },
    { rows: [...now], sort: sort[1], query: query[1]! },
    (key) => key,
  );

test("a few songs in or out move their neighbours, and only the new ones fade in", () => {
  assert.deepEqual(change("abd", "abcd"), { kind: "moved", arrived: new Set("c") });
  assert.deepEqual(change("bc", "abcd"), { kind: "moved", arrived: new Set("ad") });
  assert.deepEqual(change("abcd", "abd"), { kind: "moved", arrived: new Set() });
});

test("typing in Find moves the rows that stay, whatever leaves", () => {
  assert.deepEqual(change("abcdefgh", "bf", { query: ["", "x"] }), {
    kind: "moved",
    arrived: new Set(),
  });
});

test("a chosen order is told from one that came by itself, once its rows are there", () => {
  const sort = ["title", "added"];
  assert.deepEqual(change("abc", "cba", { sort }), { kind: "sorted", chosen: true });
  const rows = ["a"];
  const list = { rows, query: "" };
  const keyOf = (key: string) => key;
  assert.deepEqual(rowChange({ ...list, sort: "title" }, { ...list, sort: "added" }, keyOf), {
    kind: "none",
  });
});

test("a list that names no order is sorted when more than one song is elsewhere", () => {
  assert.deepEqual(change("abcd", "dcba"), { kind: "sorted", chosen: false });
  assert.deepEqual(change("abcd", "bdac"), { kind: "sorted", chosen: false });
  for (const dragged of ["bcda", "dabc", "acbd"])
    assert.deepEqual(change("abcd", dragged), { kind: "none" }, `a drag to ${dragged}`);
});

test("release dates that come in reorder a playlist under the same sort", () => {
  const list = { sort: "releaseDate", query: "", reorders: true };
  assert.deepEqual(
    rowChange({ ...list, rows: [..."abcd"] }, { ...list, rows: [..."bdac"] }, (key) => key),
    { kind: "sorted", chosen: false },
  );
});

test("a first read, a sync or a dragged song animates nothing here", () => {
  for (const [before, now] of [
    ["", "abc"],
    ["ab", "abcdefg"],
    ["abc", "acb"],
    ["abc", "xyzw"],
  ] as const)
    assert.deepEqual(change(before, now), { kind: "none" }, `${before} → ${now}`);
});

test("only a change above the first row in sight leaves the rest where they are", () => {
  const above = (before: string, now: string, first: string) =>
    changedAbove([...before], [...now], (key) => key, first);
  assert.equal(above("abcd", "bcd", "c"), true, "one above it went");
  assert.equal(above("bcd", "abcd", "c"), true, "Undo put one back above it");
  assert.equal(above("abcd", "abd", "b"), false, "one under it went: the rows below close up");
  assert.equal(above("abcd", "abcd", "c"), false);
});
