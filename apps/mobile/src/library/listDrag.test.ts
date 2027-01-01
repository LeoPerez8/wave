import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createElement, type ComponentType, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { countingReanimated, loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// The Playlists list's drag machinery mounts only the rows around the screen. Its first
// window is worked out from the screen's height before layout, which over-estimates it,
// so the layouts that follow leave it as it is and render nothing (#1591). The first commit
// mounts the screen's rows, and one more after the paint adds the window's rest (#2700). A list
// built out of sight mounts whole: its tab freezes before a second commit, which a tap would run.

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

/** What `react-native-screens`' DelayedFreeze freezes a hidden tab with. */
const { Freeze } = createRequire(
  createRequire(import.meta.url).resolve("react-native-screens/package.json"),
)("react-freeze") as { Freeze: ComponentType<{ freeze: boolean; children?: ReactNode }> };

/** The reactions Reanimated runs each UI frame. */
const phone: { reactions: (() => void)[] } = { reactions: [] };
Object.assign(globalThis, { __listDragPhone: phone });

const SCREEN = 800;
const ROW = 80;

const [{ useListDrag }] = await loadWithStubs<[typeof import("./listDrag.ts")]>(
  [import.meta.resolve("./listDrag.ts")],
  {
    "react-native": stubModule(
      `export const useWindowDimensions = () => ({ width: 400, height: ${SCREEN}, fontScale: 1 });`,
    ),
    "react-native-reanimated": stubModule(`
      import { useEffect, useRef } from ${JSON.stringify(import.meta.resolve("react"))};
      export * from ${JSON.stringify(countingReanimated)};
      export { default } from ${JSON.stringify(countingReanimated)};
      export const useAnimatedRef = () => ({ current: null });
      export const useScrollOffset = () => {};
      export const useAnimatedReaction = (read, react) => {
        const phone = globalThis.__listDragPhone;
        const box = useRef({ previous: null }).current;
        Object.assign(box, { read, react });
        useEffect(() => {
          const run = () => {
            const next = box.read();
            if (next !== box.previous) box.react(next, box.previous);
            box.previous = next;
          };
          run();
          phone.reactions.push(run);
          return () => { phone.reactions.splice(phone.reactions.indexOf(run), 1); };
        }, []);
      };
      export const useFrameCallback = () => ({ setActive: () => {} });
      export const measure = () => null;
      export const scrollTo = () => {};
    `),
    "react-native-gesture-handler": stubModule(`export const usePanGesture = () => ({});`),
    "react-native-worklets": stubModule(
      `export const scheduleOnRN = (fn, ...args) => fn(...args), scheduleOnUI = scheduleOnRN;`,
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

/** Where the list opens: past Find in Playlists' field, which waits above the rows. */
const OPENS_AT = 56;

const LIST: Parameters<typeof useListDrag>[0]["cells"] = { columns: 1, width: 0, height: ROW };

const mountList = (
  count: number,
  { hidden = false, boundary = 0, cells = LIST, above = 0 } = {},
) => {
  frames = [];
  const renders: Drag[] = [];
  const moves: number[][] = [];
  function List() {
    renders.push(
      useListDrag({
        count,
        cells,
        bottomInset: 0,
        initialOffset: OPENS_AT,
        above,
        inSight: !hidden,
        boundary,
        move: (from, to) => {
          moves.push([from, to]);
          return false;
        },
      }),
    );
    return null;
  }
  const screen = (freeze: boolean) => createElement(Freeze, { freeze }, createElement(List));
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(screen(false));
  });
  return {
    renders,
    moves,
    freeze: (frozen: boolean) => act(() => renderer!.update(screen(frozen))),
    /** The finger or a fling moves the list to [offset], and the next UI frame sees it. */
    scrollTo: (offset: number) =>
      act(() => {
        renders.at(-1)!.drag.scroll.set(offset);
        for (const run of phone.reactions) run();
      }),
    unmount: () => act(() => renderer!.unmount()),
  };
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

test("the first commit leaves out the rows that the screen's head pushes under its bottom edge", async () => {
  // A row that starts on screen counts, however little of it shows.
  for (const [above, rows] of [
    [ROW * 2, 8],
    [ROW * 2 - 1, 9],
    [SCREEN * 2, 1],
  ] as const) {
    const list = mountList(60, { above });
    try {
      assert.deepEqual(list.renders.at(-1)!.indices, upTo(rows), `${above} dp above`);
      await paint();
      assert.equal(list.renders.length, 2);
      assert.deepEqual(list.renders.at(-1)!.indices, upTo((SCREEN * 2) / ROW));
    } finally {
      list.unmount();
    }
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
    assert.equal(
      list.renders.at(-1)!.indices.length,
      Math.ceil((OPENS_AT + SCREEN * 1.5 * 2) / ROW),
    );
    assert.equal(list.renders.length, 2);
  } finally {
    list.unmount();
  }
});

test("any scroll before the paint mounts the rest at once, still in two renders", async () => {
  // A nudge, a short scroll that needs 13 rows, and most of a screen.
  for (const distance of [2, 240, SCREEN / 2]) {
    const list = mountList(60);
    try {
      list.scrollTo(OPENS_AT + distance);
      assert.deepEqual(
        list.renders.at(-1)!.indices.slice(0, (SCREEN * 2) / ROW),
        upTo((SCREEN * 2) / ROW),
        `the whole window after ${distance} dp`,
      );
      await paint();
      assert.equal(list.renders.length, 2);
    } finally {
      list.unmount();
    }
  }
});

test("a fling past the window before the paint mounts the whole window where it went", async () => {
  const list = mountList(60);
  try {
    list.scrollTo(SCREEN * 2);
    const rows = Array.from({ length: (SCREEN * 3) / ROW }, (_, index) => index + SCREEN / ROW);
    assert.deepEqual(list.renders.at(-1)!.indices, rows);
    await paint();
    assert.equal(list.renders.length, 2);
  } finally {
    list.unmount();
  }
});

test("a drag stops where its item's group ends, and drops there", () => {
  const list = mountList(6, { boundary: 2 });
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

test("opening past Find's field isn't a scroll: the rest still waits for the paint", () => {
  const list = mountList(60);
  try {
    list.scrollTo(OPENS_AT);
    act(() => list.renders.at(-1)!.onLayout(layoutEvent(SCREEN - 140)));
    assert.equal(list.renders.length, 1);
  } finally {
    list.unmount();
  }
});

test("a tile of the grid goes anywhere in its group, across and down, and stops at the boundary", () => {
  const [ACROSS, DOWN] = [180, 230];
  const list = mountList(9, {
    boundary: 3,
    cells: { columns: 2, width: ACROSS, height: DOWN },
  });
  try {
    const { drag, handlers } = list.renders.at(-1)!;
    /** Holds tile [from], moves it by [across] and [down] cells and lets go; where it stood, in cells. */
    const dragBy = (from: number, across: number, down: number) => {
      drag.active.set(from);
      handlers.onDragBegin(from);
      handlers.onDragMove(across * ACROSS, down * DOWN);
      const stood = [drag.dragX.get() / ACROSS, drag.dragY.get() / DOWN];
      handlers.onDrop(false);
      return stood;
    };
    // Three pinned: 0 1 / 2, and the rest from beside the third: 3 / 4 5 / 6 7 / 8.
    assert.deepEqual(dragBy(0, 1, 0), [1, 0]);
    assert.deepEqual(dragBy(0, 0, 1), [0, 1]);
    assert.deepEqual(dragBy(4, 1, 1), [1, 1]);
    assert.deepEqual(dragBy(8, 1, -2), [1, -2]);
    // Past the boundary: the third pinned stays on its side, the rest below the pinned ones.
    assert.deepEqual(dragBy(2, 0, 3), [0, 0]);
    assert.deepEqual(dragBy(5, 0, -2), [0, -1]);
    assert.deepEqual(list.moves, [
      [0, 1],
      [0, 2],
      [4, 7],
      [8, 5],
      [2, 2],
      [5, 3],
    ]);
  } finally {
    list.unmount();
  }
});

test("a list built out of sight mounts whole, so the tap that shows it adds no rows", async () => {
  const whole = upTo((SCREEN * 2) / ROW);
  const list = mountList(60, { hidden: true });
  try {
    assert.equal(list.renders.length, 1);
    assert.deepEqual(list.renders[0]!.indices, whole);
    list.freeze(true);
    await paint();
    list.freeze(false);
    const shown = list.renders.length;
    assert.deepEqual(list.renders.at(-1)!.indices, whole);
    await paint();
    assert.equal(list.renders.length, shown, "nothing left for after the tap");
  } finally {
    list.unmount();
  }
});

test("two pinned tiles fill the grid's first row: they swap across and go no lower", () => {
  const list = mountList(6, {
    boundary: 2,
    cells: { columns: 2, width: 180, height: 230 },
  });
  try {
    const { drag, handlers } = list.renders.at(-1)!;
    drag.active.set(0);
    handlers.onDragBegin(0);
    handlers.onDragMove(0, 250);
    assert.deepEqual([drag.dragX.get(), drag.dragY.get()], [0, 0]);
    handlers.onDragMove(180, 250);
    assert.deepEqual([drag.dragX.get(), drag.dragY.get()], [180, 0]);
    handlers.onDrop(false);
    assert.deepEqual(list.moves, [[0, 1]]);
  } finally {
    list.unmount();
  }
});

test("a list gone before the paint adds nothing after it", async () => {
  const list = mountList(60);
  const errors: unknown[] = [];
  const { error } = console;
  console.error = (...said: unknown[]) => errors.push(said);
  try {
    list.unmount();
    await paint();
  } finally {
    console.error = error;
  }
  assert.equal(list.renders.length, 1);
  assert.deepEqual(
    errors.filter((said) => !String(said).includes("deprecated")),
    [],
  );
});
