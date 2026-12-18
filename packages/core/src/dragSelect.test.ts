import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  dragSelectTo,
  edgeScrollSpeed,
  endDragSelect,
  selectionOf,
  startDragSelect,
  type DragSelect,
  type DragStep,
} from "./index.ts";

const rows = ["a", "b", "c", "d", "e", "f", "g", "h"];
const checked = (drag: DragSelect<string>) => rows.filter((key) => drag.selection.keys.has(key));
const begin = (selected: string[], from: number, canCheck?: (key: string) => boolean) => {
  const step = startDragSelect(selectionOf(selected), rows, from, canCheck);
  assert.ok(step);
  return step;
};
const move = (step: DragStep<string>, ...to: number[]) =>
  to.reduce((last, index) => dragSelectTo(last.drag, index), step);

describe("drag-select", () => {
  test("starting on an unchecked row checks it at once, and the drag checks", () => {
    const step = begin(["g"], 2);
    assert.deepEqual(step.changed, ["c"]);
    assert.equal(step.drag.checks, true);
    assert.deepEqual(checked(step.drag), ["c", "g"]);
  });

  test("starting on a checked row unchecks, and the drag unchecks", () => {
    const step = begin(["b", "c", "d", "e"], 2);
    assert.equal(step.drag.checks, false);
    assert.deepEqual(checked(move(step, 4).drag), ["b"]);
  });

  test("checks every row the finger passes, down or up", () => {
    assert.deepEqual(checked(move(begin([], 2), 5).drag), ["c", "d", "e", "f"]);
    assert.deepEqual(checked(move(begin([], 5), 1).drag), ["b", "c", "d", "e", "f"]);
  });

  test("a jump between rows (a fast finger, an auto-scroll step) covers the rows skipped", () => {
    const step = move(begin([], 0), 6);
    assert.deepEqual(step.changed, ["b", "c", "d", "e", "f", "g"]);
  });

  test("moving back returns rows to their state before the drag", () => {
    // f was checked before; the drag checks c..g, then the finger goes back to d.
    const back = move(begin(["f", "h"], 2), 6, 3);
    assert.deepEqual(checked(back.drag), ["c", "d", "f", "h"]);
    assert.deepEqual(back.changed, ["g", "e"]);
  });

  test("crossing the start row reverses the range, leaving the other side as it was", () => {
    const step = move(begin(["a"], 3), 6, 1);
    assert.deepEqual(checked(step.drag), ["a", "b", "c", "d"]);
    // back to the start row: only the start row stays changed
    assert.deepEqual(checked(move(step, 3).drag), ["a", "d"]);
  });

  test("an uncheck drag moving back restores the checks it took away", () => {
    const step = move(begin(["c", "d", "e"], 2), 4, 2);
    assert.deepEqual(checked(step.drag), ["d", "e"]);
    assert.deepEqual(step.changed, ["e", "d"]);
  });

  test("reports only rows whose check flips: one haptic per row changed", () => {
    const step = move(begin(["d", "e"], 2), 6);
    assert.deepEqual(step.changed, ["f", "g"]);
    assert.deepEqual(dragSelectTo(step.drag, 6).changed, []);
  });

  test("passes over rows the list can't check", () => {
    const step = move(
      begin([], 1, (key) => key !== "c"),
      4,
    );
    assert.deepEqual(checked(step.drag), ["b", "d", "e"]);
    assert.equal(
      startDragSelect(selectionOf<string>([]), rows, 2, (key) => key !== "c"),
      null,
    );
  });

  test("clamps the finger to the list and starts nothing outside it", () => {
    assert.deepEqual(checked(move(begin([], 6), 40).drag), ["g", "h"]);
    assert.deepEqual(checked(move(begin([], 1), -3).drag), ["a", "b"]);
    assert.equal(startDragSelect(selectionOf<string>([]), rows, 9), null);
  });

  test("an uncheck drag over every checked row leaves an empty selection", () => {
    const step = move(begin(["b", "c"], 1), 2);
    assert.equal(endDragSelect(step.drag).keys.size, 0);
  });
});

describe("edge auto-scroll", () => {
  const edges = { height: 600, zone: 80, maxSpeed: 2400 };

  test("stands still outside the zones", () => {
    assert.equal(edgeScrollSpeed(300, 5000, edges), 0);
    assert.equal(edgeScrollSpeed(80, 5000, edges), 0);
    assert.equal(edgeScrollSpeed(520, 5000, edges), 0);
  });

  test("scrolls up near the top and down near the bottom", () => {
    assert.ok(edgeScrollSpeed(20, 5000, edges) < 0);
    assert.ok(edgeScrollSpeed(580, 5000, edges) > 0);
  });

  test("runs faster the closer to the edge", () => {
    const outer = edgeScrollSpeed(540, 5000, edges);
    const inner = edgeScrollSpeed(590, 5000, edges);
    assert.ok(inner > outer * 2);
    assert.equal(edgeScrollSpeed(600, 5000, edges), 2400);
  });

  test("a finger past the edge (over the selection bar) runs at the edge's speed", () => {
    assert.equal(edgeScrollSpeed(700, 5000, edges), 2400);
    assert.equal(edgeScrollSpeed(-40, 5000, edges), -2400);
  });

  test("speeds up the longer the finger is held in the zone", () => {
    const entering = edgeScrollSpeed(600, 0, edges);
    const held = edgeScrollSpeed(600, 600, edges);
    assert.ok(entering > 0 && entering < held && held < 2400);
    assert.equal(edgeScrollSpeed(600, 1200, edges), 2400);
  });

  test("a short list's zones never meet", () => {
    assert.equal(edgeScrollSpeed(100, 5000, { ...edges, height: 200 }), 0);
  });
});
