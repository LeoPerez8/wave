import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

// A list that takes another order draws its new rows unseen over the old ones: a finger held there
// checked a song that wasn't the one under it (#3358).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Pan = {
  onBegin: () => void;
  onActivate: (event: { y: number; translationY: number }) => void;
};
const scope = globalThis as unknown as { __pan: Pan };
const url = import.meta.resolve("./useDragSelect.ts");
const [{ useDragSelect }] = await loadWithStubs<[typeof import("./useDragSelect.ts")]>([url], {
  ...nativeStubs(),
  ...stubImports(
    [url],
    /^(react$|react-native$|react-native-reanimated|@wave\/core|\.\/(dragRows|selectToHere)$)/,
    {
      "./selection": {
        currentSelection: "() => ({ keys: new Set(), selecting: false })",
      },
      "./selectionChromeEdges": { selectionChromeEdges: "{ get: () => ({}) }" },
      "@/motion/measureRect": { measureRectNow: "() => undefined", measureRect: "() => {}" },
      "@/catalog/grid": { grid: "{ row: 56 }" },
    },
  ),
  "react-native-reanimated": stubModule(`
    export const useSharedValue = (value) => ({ get: () => value, set: (next) => { value = next; } });
    export const useFrameCallback = () => ({ setActive() {} }), scrollTo = () => {};
  `),
  "expo-haptics": stubModule(
    `export const ImpactFeedbackStyle = { Light: "light" }, impactAsync = async () => {};`,
  ),
  "react-native-gesture-handler": stubModule(
    `export const usePanGesture = (pan) => { globalThis.__pan = pan; return {}; };`,
  ),
});

test("a finger held on rows that turn, or that can't be seen yet, checks nothing", () => {
  globalThis.requestAnimationFrame ??= () => 0;
  globalThis.cancelAnimationFrame ??= () => {};
  let checks = 0;
  let seen = 0;
  let drag!: ReturnType<typeof useDragSelect<string>>;
  const list = {
    current: { getState: () => ({ scroll: 0, positionAtIndex: (at: number) => at * 56 }) },
  };
  function List() {
    const shown = useDragSelect<string>({
      list: list as never,
      data: ["a", "b", "c"],
      keyOf: (row) => row,
      selection: { selecting: false, set: () => void checks++ },
    });
    useLayoutEffect(() => {
      drag = shown;
    });
    return null;
  }
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(List));
  });
  const inSight = (order: number) => ({
    order,
    seen: { get: () => seen, subscribe: () => () => {} },
    turning: { get: () => false, subscribe: () => () => {} },
  });
  const holds = (during = () => {}) => {
    checks = 0;
    scope.__pan.onBegin();
    during();
    scope.__pan.onActivate({ y: 60, translationY: 0 });
    return checks > 0;
  };
  drag.followTurns(inSight(0));
  assert.equal(holds(), true);
  assert.equal(
    holds(() => drag.followTurns(inSight(1))),
    false,
    "the finger was down as the order changed",
  );
  assert.equal(holds(), false, "the new rows can't be seen yet");
  seen = 1;
  assert.equal(holds(), true);
  act(() => tree.unmount());
});
