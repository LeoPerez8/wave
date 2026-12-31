import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// A dragged row lands on the row under it only when the drag counts rows by the height the list
// draws, which grows with the text (#2637).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const [{ useRowDrag, useDraggedRow }] = await loadWithStubs<[typeof import("./rowDrag.ts")]>(
  [import.meta.resolve("./rowDrag.ts")],
  {
    ...nativeStubs(),
    "react-native-reanimated": stubModule(`
      import { useState } from ${react};
      const shared = (initial) => {
        let value = initial;
        return { get: () => value, set: (next) => { value = next; } };
      };
      export const useSharedValue = (initial) => useState(() => shared(initial))[0];
      export const useAnimatedStyle = (style) => style;
      export const useAnimatedReaction = () => {}, scrollTo = () => {};
      export const useFrameCallback = () => ({ setActive() {} });
      export const withTiming = (value, _config, done) => { done?.(); return value; };
      export const Easing = { out: () => () => 0, exp: () => 0 };
    `),
    "react-native-worklets": stubModule(`
      export const scheduleOnUI = (work, ...args) => work(...args);
      export const scheduleOnRN = (work, ...args) => work(...args);
    `),
    "react-native-gesture-handler": stubModule(`export const usePanGesture = () => ({});`),
    "@/lib/useListScroll": stubModule(`
      export const useListScroll = () => ({ scrollRef: null, scroll: { get: () => 0, set() {} } });
    `),
    "@/motion/handleHold": stubModule(`export const handleHold = {};`),
    "@/perf/perf": stubModule(`export const perfCount = () => {};`),
  },
);

/** Where a row picked up at 0 lands after the finger travels [distance], over [rowHeight] rows. */
const landing = (rowHeight: number, distance: number) => {
  let to = 0;
  const List = () => {
    const drag = useRowDrag({
      list: { current: null },
      keys: ["a", "b", "c", "d", "e"],
      rowHeight,
      bottomInset: 0,
      lead: 0,
      scrollFloor: 0,
      initialScroll: 0,
      counter: "test",
      onDrop: (_key, _from, target) => {
        to = target;
      },
    });
    return createElement("list", { drag });
  };
  let tree: ReactTestRenderer | undefined;
  act(() => {
    tree = create(createElement(List));
  });
  const { rowDrag } = tree!.root.findByType("list" as never).props.drag as ReturnType<
    typeof useRowDrag
  >;
  act(() => rowDrag.begin("a", 0, 0));
  act(() => rowDrag.move(distance));
  act(() => rowDrag.drop(false));
  const top = rowDrag.liftedY.get();
  act(() => tree?.unmount());
  return { to, top };
};

test("a drag lands by the height its rows are drawn at", () => {
  assert.deepEqual(landing(56, 112), { to: 2, top: 112 });
  assert.deepEqual(landing(100, 112), { to: 1, top: 100 });
  assert.deepEqual(landing(100, 200), { to: 2, top: 200 });
});

test("a drag ends where it began when another order draws its row anew (#3358)", async () => {
  type Drag = ReturnType<typeof useRowDrag>;
  const dropped: string[] = [];
  const Row = ({ drag, id, index }: { drag: Drag; id: string; index: number }) => {
    useDraggedRow(drag.rowDrag, id, index);
    return null;
  };
  let now!: Drag;
  const List = ({ keys, order }: { keys: readonly string[]; order: number }) => {
    const drag = useRowDrag({
      list: { current: null },
      keys,
      rowHeight: 56,
      bottomInset: 0,
      lead: 0,
      scrollFloor: 0,
      initialScroll: 0,
      counter: "test",
      onDrop: (key) => void dropped.push(key),
    });
    useLayoutEffect(() => {
      now = drag;
    });
    return keys.map((id, index) => createElement(Row, { key: `${id}${order}`, drag, id, index }));
  };
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement(List, { keys: ["a", "b", "c"], order: 0 }));
  });
  await act(async () => now.rowDrag.begin("a", 0, 0));
  await act(async () => tree.update(createElement(List, { keys: ["b", "a", "c"], order: 0 })));
  assert.equal(now.drag?.key, "a", "the row that moves with its gesture stays lifted");
  await act(async () => tree.update(createElement(List, { keys: ["c", "a", "b"], order: 1 })));
  assert.equal(now.drag, null);
  assert.equal(now.rowDrag.lifted.get(), null);
  assert.equal(now.rowDrag.session.get(), null);
  assert.deepEqual(dropped, []);
  await act(async () => tree.unmount());
});
