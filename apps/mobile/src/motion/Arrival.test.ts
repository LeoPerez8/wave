import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ Arrival }, { LateShelf }] = await loadWithStubs<
  [typeof import("./Arrival.tsx"), typeof import("../home/ShelfSlot.tsx")]
>([import.meta.resolve("./Arrival.tsx"), import.meta.resolve("../home/ShelfSlot.tsx")], {
  ...nativeStubs(),
  "@/catalog/grid": stubModule("export const grid = { margin: 24 };"),
  "@/motion/MotionSlot": stubModule('export const MotionSlot = "slot";'),
});

const page = createElement("page");
const mount = (first: Parameters<typeof create>[0]) => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(first);
  });
  return tree;
};

test("what was read before the first draw is drawn bare; what comes later fades in once", () => {
  const ready = mount(createElement(Arrival, null, page));
  assert.equal((ready.toJSON() as { type: string }).type, "page");
  const late = mount(createElement(Arrival, null, false));
  assert.equal(late.toJSON(), null);
  act(() => late.update(createElement(Arrival, null, page)));
  const fade = late.root.find(
    (node) => typeof node.type === "string" && node.props.entering !== undefined,
  );
  assert.equal(fade.findAllByType("page" as never).length, 1);
  act(() => {
    ready.unmount();
    late.unmount();
  });
});

test("a Home section with something from its first read mounts no slot; an empty one opens", () => {
  const slots = (tree: ReactTestRenderer) => tree.root.findAllByType("slot" as never).length;
  const full = mount(createElement(LateShelf, null, page));
  assert.equal(slots(full), 0);
  const empty = mount(createElement(LateShelf));
  assert.equal(slots(empty), 1);
  act(() => empty.update(createElement(LateShelf, null, page)));
  assert.equal(slots(empty), 1, "the slot it opens from stays");
  assert.equal(empty.root.findAllByType("page" as never).length, 1);
  act(() => {
    full.unmount();
    empty.unmount();
  });
});
