import type { HabitHours } from "@wave/core";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Hold {
  onActivate: (at: { x: number; y: number }) => void;
  onUpdate: (at: { x: number; y: number }) => void;
  onFinalize: () => void;
}
const scope = globalThis as unknown as {
  __hour: { read: number[]; songs: Map<number, unknown>; hold?: Hold };
};
scope.__hour = { read: [], songs: new Map() };

const [{ HoursMap }] = await loadWithStubs<[typeof import("./HabitCharts.tsx")]>(
  [import.meta.resolve("./HabitCharts.tsx")],
  {
    ...nativeStubs(),
    "@/motion/Press": stubModule('export const Press = "Press";'),
    "@/motion/MotionSlot": stubModule("export const enterContent = 1, leaveContent = 1;"),
    "@/motion/MotionSwap": stubModule("export const MotionSwap = ({ children }) => children;"),
    "@/motion/Crossfade": stubModule("export const Crossfade = ({ children }) => children;"),
    "@/motion/measureRect": stubModule(
      "export const measureRectNow = () => ({ left: 24, top: 300, right: 324, bottom: 454 });",
    ),
    "@/theme/useThemeColor": stubModule(
      'export const useThemeColor = (names) => Array.isArray(names) ? ["#ffffff", "#000000"] : "#222222";',
    ),
    "@/library/routes": stubModule("export const openHistoryAt = () => {};"),
    "@/components/Text": stubModule('export const Text = "Text";'),
    "@/components/ScreenHeader": stubModule("export const useOverlayHeaderHeight = () => 80;"),
    "@/catalog/SwipeableRow": stubModule(`
      import { createContext } from ${JSON.stringify(import.meta.resolve("react"))};
      export const ClearRowsContext = createContext(false);`),
    "@/catalog/Artwork": stubModule('export const Artwork = "Artwork";'),
    "@/songs/SongList": stubModule('export const SongPreview = "SongPreview";'),
    "@/songs/mixedSongs": stubModule("export const mixedSongEntry = () => ({});"),
    "./useHourCardInView": stubModule("export const useHourCardInView = () => () => {};"),
    "./songCover": stubModule("export const statsSongCover = () => undefined;"),
    "@/home/useLocalDay": stubModule("export const useLastDefined = (value) => value;"),
    "./StatsViews": stubModule(
      "export const useRankedSongRows = (data) => ({ data, keyExtractor: ({ item }) => item });",
    ),
    "./statsHabitsRead": stubModule(`export const useHourSongs = (cell) => {
      globalThis.__hour.read.push(cell);
      return globalThis.__hour.songs.get(cell);
    };`),
    "react-native-gesture-handler": stubModule(`
      export const GestureDetector = ({ children }) => children;
      export const usePanGesture = (config) => { globalThis.__hour.hold = config; return config; };
    `),
    "react-native-worklets": stubModule(
      "export const scheduleOnRN = (run, ...args) => run(...args);",
    ),
  },
);

const FRIDAY_EVENING = 9 * 7 + 4;
const SATURDAY_NOON = 6 * 7 + 5;
const hours = Array.from({ length: 84 }, (_, cell): HabitHours => {
  const songs = cell === FRIDAY_EVENING ? 5 : cell === SATURDAY_NOON ? 2 : 0;
  return { listenedMs: songs * 600_000, artist: songs === 0 ? null : "ERRA", songs };
});
const SQUARE = { width: 300 / 12, height: 154 / 7 };
const middleOf = (cell: number) => ({
  x: (Math.floor(cell / 7) + 0.5) * SQUARE.width,
  y: ((cell % 7) + 0.5) * SQUARE.height,
});

const withMap = (check: (tree: ReactTestRenderer) => void) => {
  scope.__hour.read = [];
  scope.__hour.songs = new Map([
    [FRIDAY_EVENING, ["a", "b", "c", "d", "e"].map((item) => ({ item, countedPlays: 1 }))],
    [SATURDAY_NOON, ["f", "g"].map((item) => ({ item, countedPlays: 1 }))],
  ]);
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(HoursMap, { hours }));
  });
  for (const view of tree.root.findAll(
    (node) => typeof node.type === "string" && node.props.onLayout !== undefined,
  ))
    act(() => view.props.onLayout({ nativeEvent: { layout: { width: 300, height: 154 } } }));
  check(tree);
  act(() => tree.unmount());
};
const tap = (tree: ReactTestRenderer, cell: number) => {
  const press = tree.root.findByType("Press" as never);
  const { x, y } = middleOf(cell);
  act(() => {
    press.props.onPressIn({ nativeEvent: { locationX: x, locationY: y } });
    press.props.onPress();
  });
};
const listed = (tree: ReactTestRenderer) =>
  tree.root
    .findAllByType("SongPreview" as never)
    .map((list) => list.props.data.map(({ item }: { item: string }) => item));
const words = (tree: ReactTestRenderer) =>
  tree.root
    .findAllByType("Text" as never)
    .map((node) => node.props.children)
    .flat();

test("a tap opens the hour's songs, read only then, and another hour trades them", () =>
  withMap((tree) => {
    assert.deepEqual(scope.__hour.read, []);
    tap(tree, FRIDAY_EVENING);
    assert.deepEqual(listed(tree), [["a", "b", "c", "d", "e"]]);
    assert.ok(words(tree).includes("Friday, 6 PM to 8 PM: 50 min, mostly ERRA"));
    tap(tree, SATURDAY_NOON);
    assert.deepEqual(listed(tree), [["f", "g"]]);
  }));

test("an hour with no music says so and opens no card", () =>
  withMap((tree) => {
    tap(tree, 0);
    assert.ok(words(tree).includes("Monday, 12 AM to 2 AM: no music yet"));
    assert.deepEqual(listed(tree), []);
    assert.deepEqual(scope.__hour.read, []);
  }));

test("the same square tapped again closes its card, and takes no more touches meanwhile", () =>
  withMap((tree) => {
    tap(tree, FRIDAY_EVENING);
    tap(tree, FRIDAY_EVENING);
    assert.ok(!words(tree).some((said) => String(said).includes("mostly")));
    const card = tree.root.findAll(
      (node) => node.props.importantForAccessibility === "no-hide-descendants",
    );
    assert.ok(listed(tree).length === 0 || card.length > 0);
  }));

test("closing flies the covers the card already had, not ones that load as it goes", () =>
  withMap((tree) => {
    const covers = () => tree.root.findAllByType("Artwork" as never);
    tap(tree, FRIDAY_EVENING);
    const drawn = covers();
    assert.equal(drawn.length, 5);
    tap(tree, FRIDAY_EVENING);
    assert.ok(covers().every((cover) => drawn.includes(cover)));
    assert.equal(covers().length, 5);
  }));

test("a hold carries the label from square to square with nothing read, and lifting takes it away", () =>
  withMap((tree) => {
    const { hold } = scope.__hour;
    act(() => hold!.onActivate(middleOf(FRIDAY_EVENING)));
    assert.ok(words(tree).includes("Friday, 6 PM to 8 PM"));
    assert.ok(words(tree).includes("50 min · ERRA"));
    act(() => hold!.onUpdate(middleOf(SATURDAY_NOON)));
    assert.ok(words(tree).includes("Saturday, 12 PM to 2 PM"));
    act(() => hold!.onFinalize());
    assert.ok(!words(tree).includes("Saturday, 12 PM to 2 PM"));
    assert.deepEqual(scope.__hour.read, []);
  }));

test("a touch as long as the hold isn't a tap", (t) =>
  withMap((tree) => {
    const now = t.mock.method(Date, "now", () => 0);
    const press = tree.root.findByType("Press" as never);
    const { x, y } = middleOf(FRIDAY_EVENING);
    act(() => press.props.onPressIn({ nativeEvent: { locationX: x, locationY: y } }));
    now.mock.mockImplementation(() => 400);
    act(() => press.props.onPress());
    assert.deepEqual(listed(tree), []);
  }));
