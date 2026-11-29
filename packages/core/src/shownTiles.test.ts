import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { shownTiles } from "./index.ts";

interface Tile {
  readonly id: number;
  readonly name: string;
}

const tile = (id: number, name = `Tile ${id}`): Tile => ({ id, name });

/** A registry whose keyOf counts its calls, and whose gone tiles are kept while [keeping] says. */
const registry = (keeping = { on: false }) => {
  const calls = { keyOf: 0 };
  const tiles = shownTiles<Tile, number>(
    (item) => {
      calls.keyOf += 1;
      return item.id;
    },
    () => keeping.on,
  );
  return { tiles, calls, keeping };
};

describe("shownTiles", () => {
  test("showing and hiding parts computes no key", () => {
    const { tiles, calls } = registry();
    const row = {};
    tiles.show(row, [tile(1), tile(2)]);
    tiles.show(row, [tile(2), tile(3)]);
    tiles.hide(row);
    tiles.show({}, [tile(4)]);
    assert.equal(calls.keyOf, 0);
  });

  test("gives the tiles shown now, parts in the order they first showed", () => {
    const { tiles } = registry();
    const first = {};
    const second = {};
    tiles.show(first, [tile(1), tile(2)]);
    tiles.show(second, [tile(3)]);
    // The first part draws again (hidden and shown in one commit): it keeps its place.
    tiles.hide(first);
    tiles.show(first, [tile(2), tile(5)]);
    assert.deepEqual(
      tiles.items().map((item) => item.id),
      [2, 5, 3],
    );
  });

  test("a tile two parts show appears once, at its first place, as last drawn", () => {
    const { tiles } = registry();
    const first = {};
    const second = {};
    tiles.show(first, [tile(1, "Old"), tile(2)]);
    tiles.show(second, [tile(1, "New")]);
    assert.deepEqual(tiles.items(), [tile(1, "New"), tile(2)]);
    tiles.show(first, [tile(1, "Newest"), tile(2)]);
    assert.deepEqual(tiles.items(), [tile(1, "Newest"), tile(2)]);
  });

  test("a hidden part's tiles leave the list", () => {
    const { tiles } = registry();
    const first = {};
    tiles.show(first, [tile(1)]);
    tiles.show({}, [tile(2)]);
    tiles.hide(first);
    assert.deepEqual(tiles.items(), [tile(2)]);
  });

  test("while gone tiles are kept, a tile that left is found as last seen", () => {
    const { tiles, keeping } = registry();
    const row = {};
    tiles.show(row, [tile(1, "First"), tile(2)]);
    keeping.on = true;
    tiles.show(row, [tile(1, "Renamed"), tile(2)]);
    tiles.hide(row);
    assert.deepEqual(tiles.lookup(1), tile(1, "Renamed"));
    assert.deepEqual(tiles.lookup(2), tile(2));
    assert.equal(tiles.lookup(9), undefined);
  });

  test("tiles that leave while none are kept are forgotten", () => {
    const { tiles, keeping } = registry();
    const row = {};
    tiles.show(row, [tile(1)]);
    tiles.hide(row);
    assert.equal(tiles.lookup(1), undefined);
    // Kept ones are dropped at the next change made with nothing kept.
    keeping.on = true;
    const other = {};
    tiles.show(other, [tile(2)]);
    tiles.hide(other);
    assert.deepEqual(tiles.lookup(2), tile(2));
    keeping.on = false;
    tiles.show({}, [tile(3)]);
    assert.equal(tiles.lookup(2), undefined);
  });
});
