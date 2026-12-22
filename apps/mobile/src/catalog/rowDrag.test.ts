import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// A dragged row lands on the row under it only when the drag counts rows by the height the list
// draws, which grows with the text (#2637).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const [{ useRowDrag }] = await loadWithStubs<[typeof import("./rowDrag.ts")]>(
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
