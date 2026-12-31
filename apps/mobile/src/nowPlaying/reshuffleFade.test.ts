import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// Shuffling 2,600 songs drew the whole new list in the tap, and the motion stopped for seconds
// (#3358). The rows in sight fade out first, and the list takes the new order while none shows.

const paints: (() => void)[] = [];
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __paints: paints });
const [{ useReshuffleFade }] = await loadWithStubs<[typeof import("./reshuffleFade.ts")]>(
  [import.meta.resolve("./reshuffleFade.ts")],
  {
    ...flightStubs,
    "@/lib/afterPaint": stubModule(
      `export const afterPaint = () => new Promise(done => globalThis.__paints.push(done));`,
    ),
  },
);

let now: ReturnType<typeof useReshuffleFade<string>>;
function List({ order, count, moves }: { order: string; count: number; moves: boolean }) {
  const shown = useReshuffleFade(order, count, moves);
  useLayoutEffect(() => {
    now = shown;
  });
  return null;
}
let tree: ReactTestRenderer | undefined;
const show = (order: string, count: number, moves = true) =>
  act(async () => {
    const list = createElement(List, { order, count, moves });
    if (tree) tree.update(list);
    else tree = create(list);
  });
const pass = (ms: number) =>
  act(async () => [...phone.running.values()].forEach((tick) => tick(ms)));
const paint = () => act(async () => paints.splice(0).forEach((done) => done()));
const seen = () => [now.queue, now.reshuffles, now.opacity.get()];

beforeEach(async () => {
  phone.running.clear();
  paints.length = 0;
  await act(async () => tree?.unmount());
  tree = undefined;
});

test("the new order shows only once the old rows are gone, then fades in after it is painted", async () => {
  await show("abc", 0);
  await show("cab", 1);
  assert.deepEqual(seen(), ["abc", 0, 1]);
  await pass(60);
  assert.deepEqual(seen(), ["abc", 0, 0.5]);
  await pass(60);
  assert.deepEqual(seen(), ["cab", 1, 0]);
  await paint();
  await pass(1_000);
  assert.deepEqual(seen(), ["cab", 1, 1]);
});

test("a reorder during another's fade shows the last order, and the rows come back once", async () => {
  await show("abc", 0);
  await show("cab", 1);
  await pass(60);
  await show("bca", 2);
  await paint();
  assert.equal(now.queue, "abc");
  await pass(120);
  assert.deepEqual(seen(), ["bca", 2, 0]);
  await paint();
  await pass(1_000);
  assert.equal(now.opacity.get(), 1);
});

test("any other change shows at once, and so does a reorder out of sight or with less motion", async () => {
  await show("abc", 0);
  await show("bc", 0);
  assert.deepEqual(seen(), ["bc", 0, 1]);
  await show("cb", 1, false);
  assert.deepEqual(seen(), ["cb", 1, 1]);
  await show("bc", 2);
  await show("bc", 2, false);
  await paint();
  await pass(1_000);
  assert.deepEqual(seen(), ["bc", 2, 1], "hidden halfway, the rows are there");
});
