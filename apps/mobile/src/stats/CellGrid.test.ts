import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

// Use the same TSX transform shipped by Expo, without changing app dependencies.
const expoRequire = createRequire(import.meta.resolve("expo"));
const babel = expoRequire("@babel/core");

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const boundary = `data:text/javascript,${encodeURIComponent(`
  export const View = "View", Press = "Press";
  export const measureRectNow = () => globalThis.__gridPlace;
  export const useThemeColor = () => ["#ffffff", "#000000"];
`)}`;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "react-native" || specifier.startsWith("@/"))
      return { url: boundary, shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith("/CellGrid.tsx"))
      return {
        format: "module",
        shortCircuit: true,
        source: babel.transformSync(readFileSync(new URL(url), "utf8"), {
          filename: new URL(url).pathname,
          configFile: false,
          babelrc: false,
          presets: [
            [
              expoRequire.resolve("babel-preset-expo"),
              { disableImportExportTransform: true, enableBabelRuntime: false },
            ],
          ],
        }).code,
      };
    return next(url, context);
  },
});
const { CellGrid } = await import("./CellGrid.tsx");
hooks.deregister();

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
