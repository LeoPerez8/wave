import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ComponentType } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// #3487: a row's icon is one native view with the drawing Tabler gives react-native-svg, where
// react-native-svg mounts a view per Svg, group and path.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Props = { size?: number; color: string; strokeWidth?: number };
type Load = { rowIcon: (icon: unknown) => ComponentType<Props> };
type Module = { default: unknown };

const svg = stubModule(`
  export const Svg = "Svg", Path = "Path", Circle = "Circle";
  export default Svg;
`);
Object.assign(globalThis, { expo: { getViewConfig: () => ({}) } });
const [{ rowIcon }, star, fileOff, grip, pause, check] = await loadWithStubs<
  [Load, Module, Module, Module, Module, Module]
>(
  [
    import.meta.resolve("./rowIcon.tsx"),
    import.meta.resolve("@tabler/icons-react-native/IconStarFilled"),
    import.meta.resolve("@tabler/icons-react-native/IconFileOff"),
    import.meta.resolve("@tabler/icons-react-native/IconGripVertical"),
    import.meta.resolve("@tabler/icons-react-native/IconPlayerPauseFilled"),
    import.meta.resolve("@tabler/icons-react-native/IconCheck"),
  ],
  {
    "react-native": stubModule(`
      export const Platform = { OS: "android" };
      export const processColor = colour => "int:" + colour;
    `),
    "react-native-svg": svg,
    expo: stubModule(`export const requireNativeView = (module, name) => name;`),
  },
);

const mount = async (Icon: unknown, props: Props) => {
  let renderer!: ReactTestRenderer;
  await act(() => {
    renderer = create(createElement(Icon as ComponentType<Props>, props));
  });
  return renderer;
};
/** The native views of a tree. react-native-svg's Svg is two of them: itself and its group. */
const views = (renderer: ReactTestRenderer) =>
  renderer.root
    .findAll((node) => typeof node.type === "string")
    .reduce((sum, node) => sum + ((node.type as unknown) === "Svg" ? 2 : 1), 0);
const drawn = (renderer: ReactTestRenderer) =>
  renderer.root.findByType("RowIcon" as never).props as {
    paths: string[];
    ink: string;
    stroke: number;
    style: { width: number; height: number };
  };
const tablerPaths = async (Icon: unknown, props: Props) =>
  (await mount(Icon, props)).root.findAllByType("Path" as never).map((path) => path.props.d);

test("an icon is one native view, however many paths it has", async () => {
  for (const [icon, before] of [
    [star, 3],
    [check, 3],
    [grip, 3],
    [fileOff, 4],
    [pause, 4],
  ] as const) {
    const props = { size: 14, color: "#ff8800" };
    assert.equal(views(await mount(icon.default, props)), before);
    assert.equal(views(await mount(rowIcon(icon.default), props)), 1);
  }
});

test("it draws Tabler's own paths, each painted apart", async () => {
  for (const icon of [star, fileOff, grip, pause, check]) {
    const props = { size: 18, color: "#ff8800", strokeWidth: 1.5 };
    assert.deepEqual(
      drawn(await mount(rowIcon(icon.default), props)).paths,
      await tablerPaths(icon.default, props),
    );
  }
});

test("a filled icon has no stroke, and an outline one has the width asked for", async () => {
  const props = { size: 18, color: "#ff8800", strokeWidth: 1.5 };
  assert.equal(drawn(await mount(rowIcon(star.default), props)).stroke, 0);
  assert.equal(drawn(await mount(rowIcon(pause.default), props)).stroke, 0);
  assert.equal(drawn(await mount(rowIcon(fileOff.default), props)).stroke, 1.5);
  const plain = drawn(await mount(rowIcon(check.default), { color: "#ff8800" }));
  assert.equal(plain.stroke, 2);
  assert.deepEqual(plain.style, { width: 24, height: 24 });
});

test("a new colour or size changes the same view", async () => {
  const Star = rowIcon(star.default);
  const row = await mount(Star, { size: 14, color: "#ff8800" });
  const before = row.root.findByType("RowIcon" as never);
  assert.equal(before.props.ink, "int:#ff8800");
  await act(() => row.update(createElement(Star, { size: 20, color: "#00ff0080" })));
  const after = row.root.findByType("RowIcon" as never);
  assert.equal(after.instance, before.instance);
  assert.equal(after.props.ink, "int:#00ff0080");
  assert.deepEqual(after.props.style, { width: 20, height: 20 });
});

test("a size between two dp is cut to the dp, as react-native-svg cuts it", async () => {
  const mark = await mount(rowIcon(check.default), { size: 40 / 3, color: "#fff" });
  assert.deepEqual(drawn(mark).style, { width: 13, height: 13 });
});

test("it says nothing to a screen reader, like the icon it replaces", async () => {
  const mark = await mount(rowIcon(star.default), { size: 14, color: "#fff" });
  assert.deepEqual(Object.keys(drawn(mark)).sort(), ["ink", "paths", "stroke", "style"]);
});

test("anything but a plain Tabler icon draws itself", async () => {
  const own = () => createElement("own");
  const row = await mount(rowIcon(own), { color: "#fff" });
  assert.equal(row.root.findAllByType("own" as never).length, 1);
});
