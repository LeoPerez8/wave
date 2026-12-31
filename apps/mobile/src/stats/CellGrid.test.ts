import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ CellGrid }] = await loadWithStubs<[typeof import("./CellGrid.tsx")]>(
  [import.meta.resolve("./CellGrid.tsx")],
  {
    ...nativeStubs(),
    "@/motion/Press": stubModule('export const Press = "Press";'),
    "@/motion/MotionSlot": stubModule("export const enterContent = 1;"),
    "@/motion/measureRect": stubModule(
      "export const measureRectNow = () => globalThis.__gridPlace;",
    ),
    "@/theme/useThemeColor": stubModule(
      'export const useThemeColor = () => ["#ffffff", "#000000"];',
    ),
  },
);

// Three weeks, 20 dp a square: the first two days of the first aren't there, day 9 was silent.
const cells = Array.from({ length: 21 }, (_, day) =>
  day < 2 ? null : { shade: 0.5, said: `Day ${day}`, playId: day === 9 ? null : day },
);

type OnPress = Parameters<typeof CellGrid>[0]["onPress"];
const render = (onPress: OnPress): ReactTestRenderer => {
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(
      createElement(CellGrid, {
        cells,
        opens: ({ playId }) => playId !== null,
        summary: "Three weeks",
        radius: 2,
        start: 20,
        onPress,
      }),
    );
  });
  return renderer!;
};

test("a tap opens the day under the finger, or the nearest that opens", () => {
  const opened: number[] = [];
  const grid = render((index) => opened.push(index));
  const root = grid.root.findByProps({ accessible: true });
  const press = grid.root.findByType("Press" as never);
  root.props.onLayout({ nativeEvent: { layout: { width: 60, height: 140 } } });
  for (const [x, y] of [
    [5, 45],
    [59, 139],
    [25, 58],
  ]) {
    press.props.onPressIn({ nativeEvent: { locationX: x, locationY: y } });
    press.props.onPress();
  }
  assert.deepEqual(opened, [2, 20, 10]);
  act(() => grid.unmount());
});

test("a screen reader moves over the days that open, each by name, and opens the one it is on", () => {
  const opened: number[] = [];
  const grid = render((index) => opened.push(index));
  const root = () => grid.root.findByProps({ accessible: true });
  const run = (actionName: string) =>
    act(() => root().props.onAccessibilityAction({ nativeEvent: { actionName } }));
  const said = () => root().props.accessibilityValue.text;
  assert.equal(root().props.accessibilityLabel, "Three weeks");
  assert.equal(said(), "Day 20");
  run("increment");
  assert.equal(said(), "Day 20");
  for (let step = 0; step < 10; step++) run("decrement");
  assert.equal(said(), "Day 10");
  run("decrement");
  assert.equal(said(), "Day 8");
  for (let step = 0; step < 10; step++) run("decrement");
  assert.equal(said(), "Day 2");
  run("activate");
  assert.deepEqual(opened, [2]);
  act(() => grid.unmount());
});

test("a tapped square says where it is now, wherever the page has scrolled since", () => {
  let place: Parameters<OnPress>[1] = () => undefined;
  const grid = render((_, at) => (place = at));
  act(() =>
    grid.root
      .findByProps({ accessible: true })
      .props.onAccessibilityAction({ nativeEvent: { actionName: "activate" } }),
  );
  assert.equal(place(), undefined, "a grid that isn't laid out has no place to leave from");
  const scope = globalThis as { __gridPlace?: unknown };
  scope.__gridPlace = { left: 24, top: 300, right: 88, bottom: 452 };
  assert.deepEqual(place(), { left: 68, top: 432, right: 88, bottom: 452 });
  scope.__gridPlace = undefined;
  act(() => grid.unmount());
});

test("the ring goes to the square tapped, and is the size of one", () => {
  const draw = (selected: number | null) =>
    createElement(CellGrid, {
      cells,
      opens: () => true,
      summary: "Three weeks",
      radius: 2,
      selected,
      start: 20,
      onPress: () => {},
    });
  let grid!: ReactTestRenderer;
  act(() => {
    grid = create(draw(null));
  });
  const rings = () =>
    grid.root.findAll((node) => /border-foreground/.test(String(node.props.className ?? "")));
  const place = () => {
    const [box, moved] = rings().at(-1)!.props.style;
    return [box.width, box.height, ...moved.transform.flatMap(Object.values)].map(Math.round);
  };
  assert.equal(rings().length, 0);
  act(() => grid.update(draw(0)));
  const frame = grid.root
    .findByType("Press" as never)
    .findAll((node) => node.props.onLayout !== undefined)[0]!;
  act(() => frame.props.onLayout({ nativeEvent: { layout: { width: 64, height: 152 } } }));
  assert.deepEqual(place(), [20, 20, 0, 0]);
  act(() => grid.update(draw(8)));
  act(() => grid.update(draw(8)));
  assert.deepEqual(place(), [20, 20, 22, 22]);
  act(() => grid.unmount());
});
