import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { threadMs } from "./threadTime.ts";
import { describe, test } from "node:test";

import {
  allSelected,
  clearSelection,
  dragSelectTo,
  startDragSelect,
  selectAll,
  selectableRows,
  isSelected,
  NO_SELECTION,
  selectedCount,
  selectedInOrder,
  selectionOf,
  selectionWithin,
  toggleSelected,
  withSelectedKept,
  type Selection,
} from "./index.ts";

const same = (key: string) => key;

describe("selection", () => {
  test("eligible rows are read once across the first check, drag and Select All", () => {
    let reads = 0;
    const rows = selectableRows(["b", "gone", "a"], same, (key) => {
      reads++;
      return key !== "gone";
    });
    assert.equal(reads, 0);
    const first = selectionOf(["a"]);
    assert.equal(rows.allSelected(first), false);
    assert.deepEqual(rows.selected(first), ["a"]);
    assert.deepEqual(rows.selected(selectionOf(["a", "gone", "b"])), ["b", "a"]);
    assert.deepEqual(rows.items(), ["b", "a"]);
    assert.equal(rows.allSelected(selectAll(rows.items(), same)), true);
    assert.equal(reads, 3);
  });

  test("reorder keys keep every eligible matching copy across the checked prefix", () => {
    const list = ["a1", "b", "a2", "c", "a3", "a4"];
    const rows = selectableRows(
      list,
      (item) => item[0]!,
      (item) => item !== "a3",
      ["hidden"],
    );
    assert.deepEqual(rows.reorderKeys(), ["a", "b", "a", "c", "a", "a"]);
    const one = selectionOf(["a"]);
    assert.deepEqual(rows.selected(one), ["a1", "a2", "a4"]);
    assert.equal(rows.allSelected(one), false);
    assert.deepEqual(rows.selected(one), ["a1", "a2", "a4"]);
    const left = rows.retain(selectionOf(["gone", "c", "hidden", "a"]));
    assert.deepEqual([...left.keys], ["c", "hidden", "a"]);
    assert.deepEqual(rows.selected(left), ["a1", "a2", "c", "a4"]);
    assert.equal(rows.allSelected(left), false);
  });

  const hostile = {
    [Symbol.toPrimitive]() {
      throw new Error("unexpected key coercion");
    },
  };

  for (const key of [Symbol("row"), hostile]) {
    test(`row actions and checks preserve ${typeof key} identity without coercion`, () => {
      const list = ["1", key, "3", key].map((key, at) => ({ key, at }));
      const rows = selectableRows(
        list,
        (item) => item.key,
        () => true,
      );
      const lookup = rows.rowLookup();
      assert.equal(lookup(key), list[3]);
      assert.deepEqual(rows.selected(selectionOf([key, "1"])), [list[0], list[1], list[3]]);
    });
  }

  test("numeric rows ignore foreign probes without coercion", () => {
    const rows = selectableRows(
      ["1", 2, "3"],
      (key): unknown => key,
      () => true,
    );
    const lookup = rows.rowLookup();
    for (const probe of [hostile, Symbol("row"), "2", 1]) {
      assert.equal(lookup(probe), undefined);
      assert.deepEqual(rows.selected(selectionOf([probe, 2])), [2]);
    }
  });

  test("verified row actions and sparse checks agree on exact keys and eligibility", () => {
    const rows = selectableRows(["0", "01", "3", "9"], same, (key) => key !== "3", ["7"]);
    const lookup = rows.rowLookup();
    assert.equal(lookup("0"), "0");
    assert.equal(lookup("1"), undefined);
    assert.equal(lookup("3"), "3");
    assert.deepEqual(rows.selected(selectionOf(["9", "0"])), ["0", "9"]);
    assert.deepEqual(rows.selected(selectionOf(["1", "3"])), []);
    const kept = rows.retain(selectionOf(["7", "01", "3"]));
    assert.deepEqual([...kept.keys], ["7", "01"]);
    assert.deepEqual(rows.selected(kept), ["01"]);
    assert.deepEqual(rows.selected(selectionOf(["7", "0"])), ["0"]);
  });

  test("a final move, numeric tie or collision keeps all copies but actions use the last", () => {
    for (const last of ["2", "04", "1"]) {
      const list = ["1", "3", "4", last].map((key, at) => ({ key, at }));
      const rows = selectableRows(
        list,
        (item) => item.key,
        () => true,
      );
      const lookup = rows.rowLookup();
      assert.equal(lookup(last), list[3]);
      const checks = selectionOf([last, "1"]);
      assert.equal(rows.allSelected(checks), false);
      assert.deepEqual(rows.selected(checks), [list[0], list[3]]);
    }
  });

  test("reversing a drag to a single check never enumerates its lazy keys", () => {
    const rows = selectableRows(["0", "1", "2", "3"], same, () => true);
    rows.rowLookup();
    const start = startDragSelect(NO_SELECTION, rows.reorderKeys(), 1)!;
    const across = dragSelectTo(start.drag, 3);
    const back = dragSelectTo(across.drag, 1).drag.selection;
    Object.defineProperty(back.keys, Symbol.iterator, {
      value: () => assert.fail("materialized drag keys"),
    });
    assert.deepEqual(rows.selected(back), ["1"]);
  });

  test("dragging almost to All reuses the header's eligibility checks on lift", () => {
    const order = Array.from({ length: 10000 }, (_, i) => i);
    let checks = 0;
    const rows = selectableRows(
      order,
      (id) => id,
      (id) => {
        checks++;
        return id % 4 !== 1;
      },
    );
    assert.deepEqual(rows.reorderKeys(), order);
    assert.equal(checks, 0);
    const eligible = order.filter((id) => id % 4 !== 1);
    const tail = selectionOf([9999]);
    assert.deepEqual(rows.selected(tail), [9999]);
    assert.equal(rows.allSelected(tail), false);
    assert.equal(checks, 4);
    for (let end = 100; end < 7500; end += 100) {
      assert.equal(rows.allSelected(selectionOf(eligible.slice(0, end))), false);
    }
    const almost = eligible.slice(0, -2);
    const drag = selectionOf(almost);
    assert.equal(rows.allSelected(drag), false);
    assert.deepEqual(rows.selected(drag), almost);
    assert.equal(rows.allSelected(selectionOf(eligible)), true);
    assert.equal(rows.allSelected(selectionOf([...eligible.slice(1), -1])), false);
    assert.deepEqual(rows.items(), eligible);
    assert.equal(checks, order.length + 1);
  });

  test("a complete refresh checks occurrence keys once for removal, header and actions", () => {
    for (const size of [8, 10000]) {
      const before = Array.from({ length: size }, (_, i) => i);
      const checked = selectionOf(before.filter((i) => i % 4 !== 1).reverse());
      let reads = 0;
      const rows = selectableRows(
        before.slice(0, -1),
        (id) => {
          reads++;
          return id;
        },
        (id) => id % 4 !== 1,
      );
      assert.equal(reads, 0);
      const left = rows.retain(checked);
      assert.deepEqual([...left.keys], [...checked.keys].slice(1));
      assert.equal(rows.allSelected(left), true);
      assert.deepEqual(rows.selected(left), [...left.keys].reverse());
      for (let i = 0; i < 20; i++) assert.equal(rows.allSelected(selectionOf([i])), false);
      assert.equal(reads, left.keys.size);
    }
  });

  test("an occurrence becoming unavailable leaves checks and targets even after reading rows", () => {
    for (const materialized of [false, true]) {
      const rows = selectableRows(["a", "b"], same, (key) => key !== "b");
      if (materialized) rows.items();
      const left = rows.retain(selectionOf(["b", "a"]));
      assert.deepEqual([...left.keys], ["a"]);
      assert.deepEqual(rows.selected(left), ["a"]);
      assert.equal(rows.allSelected(left), true);
    }
  });

  test("an unreadable live copy stays checked without masking removals or unavailable copies", () => {
    for (const materialized of [false, true]) {
      const rows = selectableRows(["a", "b"], same, (key) => key !== "b", ["c"]);
      if (materialized) rows.items();
      const left = rows.retain(selectionOf(["d", "c", "b", "a"]));
      assert.deepEqual([...left.keys], ["c", "a"]);
      assert.deepEqual(rows.selected(left), ["a"]);
      assert.equal(rows.allSelected(left), false);
    }
  });

  test("keeping a playlist order alive releases its first selection and action items", async () => {
    setFlagsFromString("--expose-gc");
    const collect = runInNewContext("gc") as () => void;
    const list = Array.from({ length: 10_000 }, (_, i) => i);
    let keyReads = 0;
    const rows = selectableRows(
      list,
      (key) => {
        keyReads++;
        return key;
      },
      () => true,
    );
    function checkAll() {
      const selection = selectionOf(list);
      assert.equal(rows.allSelected(selection), true);
      const items = rows.selected(selection);
      assert.equal(items.length, list.length);
      return [new WeakRef(selection), new WeakRef(items)];
    }
    const refs = checkAll();
    assert.equal(keyReads, list.length);
    // WeakRef keeps its target alive until the end of the current job.
    await setImmediate();
    collect();
    assert.deepEqual(
      refs.map((ref) => ref.deref() !== undefined),
      [false, false],
    );
    assert.deepEqual(rows.selected(selectionOf([3])), [3]);
  });

  test("toggling a key checks it, toggling it again unchecks it", () => {
    const one = toggleSelected(NO_SELECTION, "b");
    assert.equal(isSelected(one, "b"), true);
    assert.equal(isSelected(one, "a"), false);
    assert.equal(selectedCount(one), 1);

    const two = toggleSelected(one, "a");
    assert.equal(selectedCount(two), 2);

    const back = toggleSelected(two, "b");
    assert.equal(isSelected(back, "b"), false);
    assert.equal(selectedCount(back), 1);
  });

  test("toggling leaves the selection it was given untouched", () => {
    const one = selectionOf(["a"]);
    toggleSelected(one, "b");
    toggleSelected(one, "a");
    assert.equal(selectedCount(one), 1);
    assert.equal(isSelected(one, "a"), true);
  });

  test("clearing unchecks everything", () => {
    assert.equal(selectedCount(clearSelection()), 0);
    assert.equal(selectedCount(NO_SELECTION), 0);
  });

  test("selected items come in the order the list shows them, whatever order they were checked in", () => {
    const list = [
      { id: 1, title: "Airbag" },
      { id: 2, title: "Bloom" },
      { id: 3, title: "Creep" },
      { id: 4, title: "Daydreaming" },
    ];
    let selection: Selection<number> = toggleSelected(NO_SELECTION, 4);
    selection = toggleSelected(selection, 1);
    selection = toggleSelected(selection, 3);
    assert.deepEqual(
      selectedInOrder(selection, list, (song) => song.id).map((song) => song.title),
      ["Airbag", "Creep", "Daydreaming"],
    );
  });

  test("re-sorting the list keeps the same items selected, now in the new order", () => {
    const byTitle = ["a", "b", "c", "d"];
    const reversed = byTitle.toReversed();
    const selection = selectionOf(["b", "d"]);
    assert.deepEqual(
      selectedInOrder(selection, byTitle, (key) => key),
      ["b", "d"],
    );
    assert.deepEqual(
      selectedInOrder(selection, reversed, (key) => key),
      ["d", "b"],
    );
  });

  test("select all checks every item in the list", () => {
    const list = [{ id: 7 }, { id: 3 }, { id: 9 }];
    const all = selectAll(list, (item) => item.id);
    assert.equal(selectedCount(all), 3);
    assert.deepEqual(
      selectedInOrder(all, list, (item) => item.id).map((item) => item.id),
      [7, 3, 9],
    );
  });

  test("everything is selected only once every item in the list is checked", () => {
    const list = ["a", "b", "c"];
    assert.equal(allSelected(selectionOf(["a", "b"]), list, same), false);
    assert.equal(allSelected(selectionOf(["c", "a", "b"]), list, same), true);
    assert.equal(allSelected(selectionOf(["a", "b", "gone"]), list, same), false);
    assert.equal(allSelected(NO_SELECTION, [], same), false);
  });

  test("select all copes with tens of thousands of items", () => {
    const list = Array.from({ length: 50_000 }, (_, index) => index);
    const started = threadMs();
    const all = selectAll(list, (key) => key);
    assert.equal(
      allSelected(all, list, (key) => key),
      true,
    );
    assert.equal(selectedInOrder(toggleSelected(all, 0), list, (key) => key).length, 49_999);
    assert.ok(threadMs() - started < 200);
  });

  test("items no longer in the list drop out", () => {
    assert.deepEqual(
      selectedInOrder(selectionOf(["a", "gone"]), ["a", "b"], (key) => key),
      ["a"],
    );
  });
});

type Song = { readonly id: string };
const song = (id: string): Song => ({ id });
const byId = (item: Song) => item.id;

describe("checked items that left the list (a search query changed)", () => {
  const known = new Map(["a", "b", "c", "d", "e"].map((id) => [id, song(id)]));
  const lookup = (id: string) => known.get(id);

  test("stay checked: they follow the shown items, in the order they were checked", () => {
    // Checked d, then a, then b, then c while other queries showed them.
    const checked = ["d", "a", "b", "c"].reduce(toggleSelected<string>, NO_SELECTION);
    const shown = [song("c"), song("e"), song("a")];

    const list = withSelectedKept(shown, checked, byId, lookup);

    assert.deepEqual(list.map(byId), ["c", "e", "a", "d", "b"]);
    assert.deepEqual(selectedInOrder(checked, list, byId).map(byId), ["c", "a", "d", "b"]);
    assert.equal(selectedCount(checked), 4);
  });

  test("Select All covers the shown items without dropping the kept ones", () => {
    const checked = selectionOf(["d"]);
    const shown = [song("a"), song("b")];
    assert.equal(allSelected(checked, withSelectedKept(shown, checked, byId, lookup), byId), false);

    const list = withSelectedKept(shown, checked, byId, lookup);
    const all = selectAll(list, byId);
    assert.equal(allSelected(all, withSelectedKept(shown, all, byId, lookup), byId), true);
    assert.equal(selectedCount(all), 3);
  });

  test("a checked key the lookup no longer knows is left out", () => {
    const checked = selectionOf(["gone", "a"]);
    const list = withSelectedKept([song("b")], checked, byId, lookup);
    assert.deepEqual(list.map(byId), ["b", "a"]);
  });
});

describe("checked items whose rows are gone (a match removed while selecting)", () => {
  test("are unchecked, the others staying in the order they were checked", () => {
    const checked = selectionOf(["d", "a", "gone"]);
    const left = selectionWithin(checked, ["a", "b", "d"]);
    assert.deepEqual([...left.keys], ["d", "a"]);
    assert.equal(selectedCount(selectionWithin(checked, [])), 0);
  });

  test("with every checked row still there the selection is the same one", () => {
    const checked = selectionOf(["a", "b"]);
    assert.equal(selectionWithin(checked, ["new", "a", "b", "c"]), checked);
  });
});
