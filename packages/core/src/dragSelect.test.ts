import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  coveredEdges,
  dragSelectTo,
  edgeScrollSpeed,
  endDragSelect,
  selectionOf,
  selectToHere,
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

  test("reports only rows whose check flips, and keeps the same drag when none does", () => {
    const step = move(begin(["d", "e"], 2), 6);
    assert.deepEqual(step.changed, ["f", "g"]);
    assert.deepEqual(dragSelectTo(step.drag, 6).changed, []);
    // Over rows already checked: nothing flips, and the selection isn't copied.
    const start = begin(["d", "e"], 2);
    const over = dragSelectTo(start.drag, 4);
    assert.deepEqual(over.changed, []);
    assert.equal(over.drag.to, 4);
    assert.equal(over.drag.selection, start.drag.selection);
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
  // A 600 dp list of 56 dp rows: each edge zone is one row high.
  const edges = { height: 600, row: 56 };
  const fullSpeed = 56 * 16;

  test("stands still outside the zones, which are one row high", () => {
    assert.equal(edgeScrollSpeed(300, 5000, edges), 0);
    assert.equal(edgeScrollSpeed(56, 5000, edges), 0);
    assert.equal(edgeScrollSpeed(544, 5000, edges), 0);
    assert.notEqual(edgeScrollSpeed(55, 5000, edges), 0);
    assert.notEqual(edgeScrollSpeed(545, 5000, edges), 0);
  });

  test("scrolls up near the top and down near the bottom", () => {
    assert.ok(edgeScrollSpeed(20, 5000, edges) < 0);
    assert.ok(edgeScrollSpeed(580, 5000, edges) > 0);
  });

  test("runs faster the deeper the finger is in the zone, up to 16 rows a second", () => {
    const outer = edgeScrollSpeed(550, 5000, edges);
    const inner = edgeScrollSpeed(590, 5000, edges);
    assert.ok(inner > outer * 2);
    assert.equal(edgeScrollSpeed(600, 5000, edges), fullSpeed);
  });

  test("a finger past the edge (over the selection bar) runs at the edge's speed", () => {
    assert.equal(edgeScrollSpeed(700, 5000, edges), fullSpeed);
    assert.equal(edgeScrollSpeed(-40, 5000, edges), -fullSpeed);
  });

  test("starts at 35% and reaches full speed after 1.2 s held in the zone", () => {
    assert.equal(edgeScrollSpeed(600, 0, edges), fullSpeed * 0.35);
    const held = edgeScrollSpeed(600, 600, edges);
    assert.ok(held > fullSpeed * 0.35 && held < fullSpeed);
    assert.equal(edgeScrollSpeed(600, 1200, edges), fullSpeed);
    assert.equal(edgeScrollSpeed(600, 9000, edges), fullSpeed);
  });

  test("a short list's zones never meet", () => {
    assert.equal(edgeScrollSpeed(100, 5000, { ...edges, height: 200 }), 0);
    assert.ok(edgeScrollSpeed(10, 5000, { ...edges, height: 100 }) < 0);
    assert.equal(edgeScrollSpeed(50, 5000, { ...edges, height: 100 }), 0);
  });

  test("an empty or unmeasured list never scrolls", () => {
    assert.equal(edgeScrollSpeed(0, 5000, { height: 0, row: 56 }), 0);
    assert.equal(edgeScrollSpeed(0, 5000, { height: 600, row: 0 }), 0);
  });
});

describe("select to here (TalkBack's drag-select)", () => {
  const to = (
    selected: string[],
    target: string,
    order = rows,
    canCheck?: (key: string) => boolean,
  ) => selectToHere(selectionOf(selected), order, order.indexOf(target), canCheck);

  test("checks every row from the last checked row down to this one", () => {
    const step = to(["b"], "e");
    assert.deepEqual(step.changed, ["c", "d", "e"]);
    assert.deepEqual([...step.selection.keys], ["b", "c", "d", "e"]);
  });

  test("works upwards too, from the last checked row to this one", () => {
    const step = to(["g"], "d");
    assert.deepEqual(step.changed, ["f", "e", "d"]);
    assert.deepEqual([...step.selection.keys].sort(), ["d", "e", "f", "g"]);
  });

  test("anchors on the row checked last, not the nearest one", () => {
    const step = to(["a", "f"], "c");
    assert.deepEqual(step.changed, ["e", "d", "c"]);
    assert.ok(!step.selection.keys.has("b"));
  });

  test("only adds: checked rows in the range stay checked, none outside it changes", () => {
    const step = to(["h", "c", "a"], "e");
    assert.deepEqual(step.changed, ["b", "d", "e"]);
    assert.deepEqual(
      rows.filter((key) => step.selection.keys.has(key)),
      ["a", "b", "c", "d", "e", "h"],
    );
  });

  test("the range follows the visible order: a search's rows only", () => {
    const shown = ["b", "d", "f", "h"];
    const step = to(["b"], "f", shown);
    assert.deepEqual(step.changed, ["d", "f"]);
    assert.ok(!step.selection.keys.has("c") && !step.selection.keys.has("e"));
  });

  test("a last checked row the search hides gives way to the latest one it shows", () => {
    const shown = ["b", "d", "f", "h"];
    const step = to(["d", "c"], "h", shown);
    assert.deepEqual(step.changed, ["f", "h"]);
  });

  test("with no checked row shown, it checks only this one", () => {
    const step = to(["a"], "f", ["d", "e", "f"]);
    assert.deepEqual(step.changed, ["f"]);
    assert.deepEqual([...step.selection.keys], ["a", "f"]);
  });

  test("passes over rows that can't be checked, and does nothing on one", () => {
    const canCheck = (key: string) => key !== "d";
    const step = to(["b"], "f", rows, canCheck);
    assert.deepEqual(step.changed, ["c", "e", "f"]);
    const none = to(["b"], "d", rows, canCheck);
    assert.deepEqual(none.changed, []);
    assert.deepEqual([...none.selection.keys], ["b"]);
  });

  test("a range already checked keeps the same selection", () => {
    const before = selectionOf(["a", "b", "c"]);
    const step = selectToHere(before, rows, 1);
    assert.deepEqual(step.changed, []);
    assert.equal(step.selection, before);
  });

  test("a row out of the list does nothing", () => {
    const before = selectionOf(["a"]);
    const step = selectToHere(before, rows, 99);
    assert.deepEqual(step.changed, []);
    assert.equal(step.selection, before);
  });
});

describe("the edges selection mode's chrome covers", () => {
  // A list from 0 to 800 dp in the window.
  const list = { top: 0, bottom: 800 };

  test("the header over the list's top and the bar over its foot cover their overlap", () => {
    // The header ends at 104 dp (status bar, a two-line heading at large text); the bar's top
    // edge is 700 dp down.
    assert.deepEqual(coveredEdges(list, { headerBottom: 104, barTop: 700 }), {
      top: 104,
      bottom: 100,
    });
  });

  test("a list starting under the header, or ending above the bar, is not covered there", () => {
    assert.deepEqual(coveredEdges({ top: 150, bottom: 650 }, { headerBottom: 104, barTop: 700 }), {
      top: 0,
      bottom: 0,
    });
    assert.deepEqual(coveredEdges({ top: 60, bottom: 720 }, { headerBottom: 104, barTop: 700 }), {
      top: 44,
      bottom: 20,
    });
  });

  test("chrome not drawn (yet) covers nothing, and never more than the list", () => {
    assert.deepEqual(coveredEdges(list, {}), { top: 0, bottom: 0 });
    assert.deepEqual(coveredEdges(list, { headerBottom: 900, barTop: -10 }), {
      top: 800,
      bottom: 800,
    });
  });
});
