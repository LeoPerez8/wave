import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "./renderHarness.ts";

// #1560: on the Xiaomi, a long press ran about 330 ms of JS before the menu's first commit, and
// that commit held no menu: it only re-laid the lists. Every list on screen (and every swipeable
// row) read the held finger as React state to stop scrolling while it was held, so the press
// re-rendered all of them. Now the lock lives in the scroll view and the gestures' shared value:
// holding a finger re-renders no list and no row.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const SCOPE_KEY = "__waveHoldTouchRenders";
const renders = (): Record<string, number> => {
  const global = globalThis as unknown as Record<string, Record<string, number> | undefined>;
  return (global[SCOPE_KEY] ??= {});
};
renders();
const count = (name: string) =>
  `(globalThis.${SCOPE_KEY}[${name}] = (globalThis.${SCOPE_KEY}[${name}] ?? 0) + 1)`;

const natives = nativeStubs();
const [{ LargeTitleScreen }, { SwipeableRow }, held] = await loadWithStubs<
  [
    typeof import("../components/LargeTitleScreen.tsx"),
    typeof import("../catalog/SwipeableRow.tsx"),
    typeof import("../motion/heldTouchState.ts"),
  ]
>(
  [
    import.meta.resolve("../components/LargeTitleScreen.tsx"),
    import.meta.resolve("../catalog/SwipeableRow.tsx"),
    import.meta.resolve("../motion/heldTouchState.ts"),
  ],
  {
    ...natives,
    "react-native": stubModule(`
      export const Text = "text", View = "view", Pressable = "pressable", ScrollView = "scrollView";
      export const StyleSheet = { hairlineWidth: 1, absoluteFill: {}, create: styles => styles };
      export const AppState = { currentState: "active", addEventListener: () => ({ remove() {} }) };
      export const PixelRatio = { getPixelSizeForLayoutSize: size => size * 3 };
      export const Image = "softwareImage";
      export const useWindowDimensions = () => ({ width: 400, height: 800, fontScale: 1 });
      export const Animated = { ScrollView: "legendScrollView" };
    `),
    "@/perf/perf": stubModule(`
      export const useRenderCount = name => ${count("name")};
    `),
    "react-native-safe-area-context": stubModule(
      `export const useSafeAreaInsets = () => ({ top: 0, bottom: 0, left: 0, right: 0 });`,
    ),
    "expo-router": stubModule(`export const useScrollToTop = () => {};`),
    "@/chrome/chrome": stubModule(`export const useChromeInset = () => 0;`),
    "@/pageGradient/PageGradient": stubModule(`export const PageTopGradient = () => null;`),
    "@/theme/useThemeColor": stubModule(
      `export const useThemeColor = names => (Array.isArray(names) ? names.map(() => "#ffffff") : "#ffffff");`,
    ),
    "./WaveMark": stubModule(`export const WaveMark = () => null;`),
    "./TitleLongPress": stubModule(
      `export const TitlePress = ({ children }) => children; export const TitleMenuButton = () => null;`,
    ),
    "react-native-gesture-handler": stubModule(`
      export const usePanGesture = config => { ${count(`"usePanGesture"`)}; globalThis.__waveHoldPan = config; return config; };
      export const GestureDetector = ({ children }) => children;
    `),
    "react-native-worklets": stubModule(
      `export const scheduleOnRN = (fn, ...args) => fn(...args);`,
    ),
    "@/playback/actionIcons": stubModule(`
      export const ACTION_ICONS = new Proxy({}, { get: () => "ActionIcon" });
    `),
  },
);

const at = { x: 10, y: 10 };
const scrollEnabled = (renderer: ReactTestRenderer) =>
  renderer.root.findAll((node) => (node.type as unknown) === "scrollView")[0]!.props
    .scrollEnabled as boolean | undefined;

test("holding a long-pressed finger re-renders no screen list, and still stops it scrolling", async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(LargeTitleScreen, { title: "Library" }));
  });
  try {
    const before = renders()["LargeTitleScreen"] ?? 0;
    assert.notEqual(scrollEnabled(renderer!), false, "the list scrolls before the press");
    await act(() => held.holdTouch(at));
    assert.equal(scrollEnabled(renderer!), false, "the list stops scrolling while held");
    assert.equal(renders()["LargeTitleScreen"] ?? 0, before, "the press re-rendered the screen");
    await act(() => held.releaseHeldTouch(at));
    assert.notEqual(scrollEnabled(renderer!), false, "the list scrolls again once lifted");
    assert.equal(renders()["LargeTitleScreen"] ?? 0, before, "the lift re-rendered the screen");
  } finally {
    await act(() => renderer?.unmount());
    held.cancelHeldTouch();
  }
});

const ROWS = 40;
const side = (label: string) => ({
  action: "queue" as never,
  label,
  accessibilityLabel: label,
  leaves: false,
  run: () => {},
});

test(`holding a long-pressed finger re-renders none of ${ROWS} swipeable rows, and stops their swipes`, async () => {
  type RowProps = Parameters<typeof SwipeableRow>[0];
  const swipe = { right: side("Add to Queue"), left: side("Remove") };
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        "view",
        null,
        Array.from({ length: ROWS }, (_, i) =>
          createElement(
            SwipeableRow,
            { key: i, swipe } as unknown as RowProps,
            createElement("text", null, `Song ${i}`),
          ),
        ),
      ),
    );
  });
  const enabled = () => {
    const value = (globalThis as unknown as { __waveHoldPan: { enabled: unknown } }).__waveHoldPan
      .enabled;
    return typeof value === "object" && value !== null
      ? (value as { value: boolean }).value
      : value;
  };
  try {
    const before = renders()["usePanGesture"] ?? 0;
    assert.equal(enabled(), true, "a row swipes before the press");
    await act(() => held.holdTouch(at));
    assert.equal(renders()["usePanGesture"] ?? 0, before, "the press re-rendered the rows");
    assert.equal(enabled(), false, "a row doesn't swipe while the finger is held");
    await act(() => held.releaseHeldTouch(at));
    assert.equal(enabled(), true, "a row swipes again once lifted");
    assert.equal(renders()["usePanGesture"] ?? 0, before, "the lift re-rendered the rows");
  } finally {
    await act(() => renderer?.unmount());
    held.cancelHeldTouch();
  }
});

const SRC = join(import.meta.dirname, "..");
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });

test("only the held-touch lock reads the held finger as React state (#1560)", () => {
  // The lock: the scroll views that turn their own scrolling off (`HeldScrollLock.tsx`) and the
  // shared value the gestures read. A component that re-renders when a finger is held (a list,
  // a page, a row) brings the long press's list re-render back.
  const allowed = new Set(["motion/heldTouchState.ts", "motion/HeldScrollLock.tsx"]);
  const readers = sources(SRC)
    .map((path) => relative(SRC, path).replaceAll("\\", "/"))
    .filter((path) => !allowed.has(path))
    .filter((path) =>
      /\buseListScrollable\b|\bsubscribeHeldTouch\b/.test(readFileSync(join(SRC, path), "utf8")),
    );
  assert.deepEqual(readers, []);
});

test("a song list stops scrolling in its scroll view while a finger is held (#1560)", () => {
  const list = readFileSync(join(SRC, "songs/SongList.tsx"), "utf8");
  assert.match(list, /renderScrollComponent=\{slides \? heldAnimatedListScroll : heldListScroll\}/);
});

test("Now Playing's queue stops scrolling in its scroll view while a finger is held (#1626)", () => {
  // Without it, sliding from a held Up Next or History row toward its menu scrolled the queue,
  // which took the touch from the row and closed the menu.
  const queue = readFileSync(join(SRC, "nowPlaying/QueueView.tsx"), "utf8");
  assert.match(queue, /<AnimatedLegendList[^>]*renderScrollComponent=\{queueListScroll\}/s);
  const held = readFileSync(join(SRC, "nowPlaying/HeldQueueList.tsx"), "utf8");
  assert.match(held, /return heldAnimatedListScroll\(/);
});

test("a page of rows with menus stops scrolling while a finger is held (#2612)", () => {
  // As #1626's queue: a finger that drifted before the menu came scrolled Library Health's list,
  // which took the touch from the row and called the menu off.
  const unlocked = sources(SRC)
    .filter((path) => {
      const source = readFileSync(path, "utf8");
      return /<ScrollView\b/.test(source) && /\bonMenu=|\bonLongPress=|<SongPreview\b/.test(source);
    })
    .map((path) => relative(SRC, path).replaceAll("\\", "/"));
  assert.deepEqual(unlocked, []);
});
