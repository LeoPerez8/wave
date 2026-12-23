import assert from "node:assert/strict";
import { test } from "node:test";

import { keepSame } from "./index.ts";

const row = (id: number, plays = 0) => ({ source: "library", track: { id, tags: ["a"] }, plays });

test("data that reads the same is the object it was", () => {
  const last = { most: [row(1), row(2)], count: 2 };
  assert.equal(keepSame(last, structuredClone(last)), last);
});

test("a field left undefined reads as a missing one, on either side", () => {
  const without = { id: 1 };
  const withIt = { id: 1, path: undefined };
  assert.equal(keepSame<object>(without, withIt), without);
  assert.equal(keepSame<object>(withIt, without), withIt);
  assert.deepEqual(keepSame<object>({ id: 1, gone: 2 }, { id: 1 }), { id: 1 });
  assert.deepEqual(keepSame<object>({ id: 1 }, { id: 1, came: 2 }), { id: 1, came: 2 });
});

test("only the list and the row that changed are new", () => {
  const last = { most: [row(1), row(2)], recent: [row(3)] };
  const next = { most: [row(1), row(2, 1)], recent: [row(3)] };
  const kept = keepSame(last, next);
  assert.deepEqual(kept, next);
  assert.equal(kept.recent, last.recent);
  assert.notEqual(kept.most, last.most);
  assert.equal(kept.most[0], last.most[0]);
  assert.deepEqual(last.most[1], row(2));
});

test("rows moved down by one that is new or played again keep their objects", () => {
  const last = [row(1), row(2), row(3)];
  const added = keepSame(last, [row(9), row(1), row(2)]);
  assert.deepEqual([added[1] === last[0], added[2] === last[1]], [true, true]);
  const again = keepSame(last, [row(3, 1), row(1), row(2)]);
  assert.deepEqual([again[1] === last[0], again[2] === last[1]], [true, true]);
});

test("a Map, a Date or another kind of value is never taken for the last one", () => {
  const map = new Map([[1, 2]]);
  assert.equal(keepSame(new Map([[1, 2]]), map), map);
  const date = new Date(1);
  assert.equal(keepSame(new Date(2), date), date);
  assert.deepEqual(keepSame<unknown>([], {}), {});
  assert.equal(keepSame<unknown>(null, 0), 0);
});

test("whatever changed, the answer reads as the new data", () => {
  let seed = 7;
  const pick = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
  const make = (depth: number): unknown => {
    const kind = pick(depth === 0 ? 3 : 5);
    if (kind === 0) return pick(3);
    if (kind === 1) return ["x", null, undefined][pick(3)];
    if (kind === 2) return pick(2) === 0;
    const items = Array.from({ length: pick(4) }, () => make(depth - 1));
    return kind === 3 ? items : Object.fromEntries(items.map((item, i) => [`k${i}`, item]));
  };
  const plain = (value: unknown) => JSON.stringify(value);
  for (let n = 0; n < 5000; n++) {
    const last = make(3);
    const next = make(3);
    const written = plain(next);
    assert.equal(plain(keepSame(last, next)), written);
    assert.equal(plain(next), written);
  }
});
