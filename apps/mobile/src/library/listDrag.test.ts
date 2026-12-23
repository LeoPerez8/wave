import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { countingReanimated, loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// The Playlists list's drag machinery mounts only the rows around the screen. Its first
// window is worked out from the screen's height before layout, which over-estimates it,
// so the layouts that follow leave it as it is and render nothing (#1591). The first commit
// mounts the screen's rows, and one more after the paint adds the window's rest (#2700).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** Frames asked for and not drawn yet. */
let frames: (() => void)[] = [];
Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => frames.push(run),
});
/** The first commit's paint: two frames, as `afterPaint` waits. */
const paint = () =>
  act(async () => {
    for (let frame = 0; frame < 2; frame++) {
      const due = frames;
      frames = [];
      for (const run of due) run();
    }
    await Promise.resolve();
  });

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

const upTo = (count: number) => Array.from({ length: count }, (_, index) => index);

const mountList = (count: number) => {
  frames = [];
  const renders: Drag[] = [];
  function List() {
    renders.push(
      useListDrag({
        count,
        cells: { columns: 1, width: 0, height: ROW },
        bottomInset: 0,
        move: () => false,
      }),
    );
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(List));
  });
  return { renders, unmount: () => act(() => renderer!.unmount()) };
};

test("a first mount draws the screen's rows, then the screen below in one more render", async () => {
  const list = mountList(60);
  try {
    assert.equal(list.renders.length, 1);
    assert.deepEqual(list.renders.at(-1)!.indices, upTo(SCREEN / ROW));
    await paint();
    assert.equal(list.renders.length, 2);
    assert.deepEqual(list.renders.at(-1)!.indices, upTo((SCREEN * 2) / ROW));
  } finally {
    list.unmount();
  }
});

test("a list that fits the screen has nothing to add and renders once", async () => {
  const list = mountList(6);
  try {
    await paint();
    assert.equal(list.renders.length, 1);
    assert.deepEqual(list.renders.at(-1)!.indices, upTo(6));
  } finally {
    list.unmount();
  }
});

test("laying the list out under its header renders nothing more: the window already covers it", async () => {
  const list = mountList(60);
  try {
    act(() => {
      list.renders.at(-1)!.onLayout(layoutEvent(SCREEN - 140));
      list.renders.at(-1)!.onHeaderLayout(layoutEvent(120));
    });
    assert.equal(list.renders.length, 1);
    await paint();
    assert.equal(list.renders.length, 2);
    assert.deepEqual(list.renders.at(-1)!.indices, upTo((SCREEN * 2) / ROW));
  } finally {
    list.unmount();
  }
});

test("a list taller than the screen widens the window to cover it, still in two renders", async () => {
  const list = mountList(60);
  try {
    act(() => list.renders.at(-1)!.onLayout(layoutEvent(SCREEN * 1.5)));
    await paint();
    assert.equal(list.renders.at(-1)!.indices.length, (SCREEN * 1.5 * 2) / ROW);
    assert.equal(list.renders.length, 2);
  } finally {
    list.unmount();
  }
});

test("a fling before the rest is there mounts the whole window where it went", async () => {
  const list = mountList(60);
  try {
    const { drag, onLayout } = list.renders.at(-1)!;
    drag.scroll.set(SCREEN * 2);
    act(() => onLayout(layoutEvent(SCREEN)));
    const rows = Array.from({ length: (SCREEN * 3) / ROW }, (_, index) => index + SCREEN / ROW);
    assert.deepEqual(list.renders.at(-1)!.indices, rows);
    await paint();
    assert.equal(list.renders.length, 2);
  } finally {
    list.unmount();
  }
});
