import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { countingReanimated, loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// The Playlists list's drag machinery mounts only the rows around the screen. Its first
// window is worked out from the screen's height before layout, which over-estimates it,
// so the layouts that follow leave it as it is and render nothing (#1591).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const SCREEN = 800;
const ROW = 80;

const [{ useListDrag }] = await loadWithStubs<[typeof import("./listDrag.ts")]>(
  [import.meta.resolve("./listDrag.ts")],
  {
    "react-native": stubModule(
      `export const useWindowDimensions = () => ({ width: 400, height: ${SCREEN}, fontScale: 1 });`,
    ),
    "react-native-reanimated": stubModule(`
      export * from ${JSON.stringify(countingReanimated)};
      export { default } from ${JSON.stringify(countingReanimated)};
      export const useAnimatedRef = () => ({ current: null });
      export const useScrollOffset = () => {};
      export const useAnimatedReaction = () => {};
      export const useFrameCallback = () => ({ setActive: () => {} });
      export const measure = () => null;
      export const scrollTo = () => {};
    `),
    "react-native-gesture-handler": stubModule(`export const usePanGesture = () => ({});`),
    "react-native-worklets": stubModule(
      `export const scheduleOnRN = (fn, ...args) => fn(...args);`,
    ),
    "expo-haptics": stubModule(`
      export const selectionAsync = async () => {};
      export const impactAsync = async () => {};
      export const ImpactFeedbackStyle = { Light: "light" };
    `),
    "@/catalog/grid": stubModule(`export const CELL = 8; export const grid = { row: 64 };`),
    "@/motion/handleHold": stubModule(
      `export const handleHold = { activateAfterLongPress: 300, minDistance: 0 };`,
    ),
  },
);

type Drag = ReturnType<typeof useListDrag>;

const layoutEvent = (height: number) =>
  ({ nativeEvent: { layout: { x: 0, y: 0, width: 400, height } } }) as Parameters<
    Drag["onLayout"]
  >[0];

const mountList = (count: number, boundary = 0) => {
  const renders: Drag[] = [];
  const moves: number[][] = [];
  function List() {
    renders.push(
      useListDrag({
        count,
        cells: { columns: 1, width: 0, height: ROW },
        bottomInset: 0,
        boundary,
        move: (from, to) => {
          moves.push([from, to]);
          return false;
        },
      }),
    );
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(List));
  });
  return { renders, moves, unmount: () => act(() => renderer!.unmount()) };
};

test("a first mount renders once, with the screen and the screen below it, from the screen's height", () => {
  const list = mountList(60);
  try {
    assert.equal(list.renders.length, 1);
    assert.deepEqual(
      list.renders.at(-1)!.indices,
      Array.from({ length: (SCREEN * 2) / ROW }, (_, index) => index),
    );
  } finally {
    list.unmount();
  }
});

test("laying the list out under its header renders nothing more: the window already covers it", () => {
  const list = mountList(60);
  try {
    const before = list.renders.length;
    const indices = list.renders.at(-1)!.indices;
    act(() => {
      list.renders.at(-1)!.onLayout(layoutEvent(SCREEN - 140));
      list.renders.at(-1)!.onHeaderLayout(layoutEvent(120));
    });
    assert.equal(list.renders.length, before);
    assert.deepEqual(list.renders.at(-1)!.indices, indices);
  } finally {
    list.unmount();
  }
});

test("a list taller than the screen widens the window to cover it", () => {
  const list = mountList(60);
  try {
    act(() => list.renders.at(-1)!.onLayout(layoutEvent(SCREEN * 1.5)));
    assert.equal(list.renders.at(-1)!.indices.length, (SCREEN * 1.5 * 2) / ROW);
  } finally {
    list.unmount();
  }
});

test("a drag stops where its item's group ends, and drops there", () => {
  const list = mountList(6, 2);
  try {
    const { drag, handlers } = list.renders.at(-1)!;
    const dragBy = (from: number, dy: number) => {
      drag.active.set(from);
      handlers.onDragBegin(from);
      handlers.onDragMove(0, dy);
      const stopped = drag.dragY.get();
      handlers.onDrop(false);
      return stopped;
    };
    // The first of the two pinned, pulled to the foot of the list.
    assert.equal(dragBy(0, ROW * 5), ROW);
    // The last of the rest, pulled above the pinned ones.
    assert.equal(dragBy(5, -ROW * 5), -ROW * 3);
    assert.deepEqual(list.moves, [
      [0, 1],
      [5, 2],
    ]);
  } finally {
    list.unmount();
  }
});
