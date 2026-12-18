import assert from "node:assert/strict";
import { test } from "node:test";
import { dragSelectTo, selectToHere, selectionOf, startDragSelect } from "@wave/core";

import { dragRowsThrough, keyedRows } from "./dragRows.ts";

// An album page's rows: a disc head before each disc's tracks, and the selection keys tracks.
type Row = { readonly disc: number } | { readonly track: string };
const rows: readonly Row[] = [
  { disc: 1 },
  { track: "a" },
  { track: "b" },
  { disc: 2 },
  { track: "c" },
  { track: "d" },
];
const { keyOf, canCheck } = dragRowsThrough(
  (row: Row) => ("track" in row ? row.track : null),
  (track) => `track:${track}`,
);
const order = rows.map(keyOf);
const can = (key: string) => canCheck(rows[order.indexOf(key)]!);

test("rows key by the item their selection checks; a disc head can't be checked", () => {
  assert.equal(keyOf(rows[1]!), "track:a");
  assert.equal(canCheck(rows[1]!), true);
  assert.equal(canCheck(rows[0]!), false);
  assert.equal(canCheck(rows[3]!), false);
});

test("a drag across a disc head passes over it, checking the tracks on both sides", () => {
  const start = startDragSelect(selectionOf<string>([]), order, 2, can)!;
  const step = dragSelectTo(start.drag, 5);
  assert.deepEqual([...step.drag.selection.keys], ["track:b", "track:c", "track:d"]);
  assert.deepEqual(step.changed, ["track:c", "track:d"]);
});

test("a drag that starts on a disc head starts nothing", () => {
  assert.equal(startDragSelect(selectionOf<string>([]), order, 3, can), null);
});

test("Select to here across a disc head checks the tracks only", () => {
  const step = selectToHere(selectionOf(["track:a"]), order, 4, can);
  assert.deepEqual([...step.selection.keys], ["track:a", "track:b", "track:c"]);
});

test("rows of no item never share a key with a checkable row", () => {
  const { keyOf: key } = dragRowsThrough(
    (row: string) => (row === "head" ? null : row),
    (item) => item,
  );
  assert.notEqual(key("head"), key(""));
});

test("an item the selection can't act on can't be checked either", () => {
  const { canCheck: check } = dragRowsThrough(
    (row: string) => (row === "head" ? null : row),
    (item) => item,
    (item) => item !== "gone",
  );
  assert.equal(check("song"), true);
  assert.equal(check("gone"), false);
  assert.equal(check("head"), false);
});

test("rows become their keys in order, with which keys can be checked", () => {
  const keyed = keyedRows(rows, keyOf, canCheck);
  assert.deepEqual(keyed.order, ["\u0000", "track:a", "track:b", "\u0000", "track:c", "track:d"]);
  assert.equal(keyed.canCheck?.("track:c"), true);
  assert.equal(keyed.canCheck?.("\u0000"), false);
  assert.equal(keyedRows(["x", "y"], (row) => row).canCheck, undefined);
});
