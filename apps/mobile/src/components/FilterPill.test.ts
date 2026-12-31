import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./FilterPill.tsx");
const [{ FilterPill }] = await loadWithStubs<[typeof import("./FilterPill.tsx")]>([url], {
  ...stubImports([url], /^(react|@wave\/core|@\/components\/TextButton)$/, {
    "@/catalog/grid": { CELL: "8" },
    "@/theme/useThemeColor": { useThemeColor: "name => name" },
  }),
  "react-native": stubModule(`
    export const StyleSheet = { flatten: style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean)) };
  `),
  "react-native-reanimated": stubModule(`
    import { createElement, useState } from ${JSON.stringify(import.meta.resolve("react"))};
    export const Easing = { out: value => value, cubic: "cubic" };
    export const interpolateColor = (value, _, colors) => value >= 1 ? colors[1] : colors[0];
    export const useAnimatedStyle = style => style();
    export const useSharedValue = initial => useState(() => { let value = initial; return { get: () => value, set: next => { value = next; } }; })[0];
    export const withTiming = value => value;
    const Animated = { View: props => createElement("animatedView", props, props.children) };
    export default Animated;
  `),
  "@/motion/motionDuration": stubModule(`
    export const useReducedMotion = () => false;
    export const motionDuration = value => value;
    export const timingConfig = duration => ({ duration });
  `),
  "@/motion/MotionSwap": stubModule(
    "export const MotionSwap = ({ children }) => children, MotionTint = () => null;",
  ),
  "@/components/Text": stubModule(`
    import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
    export const Text = props => createElement("text", props, props.children);
  `),
  "@tabler/icons-react-native/IconCheck": stubModule('export default "check";'),
  "@/motion/Press": stubModule('export const Press = "button";'),
  "./Text": stubModule('export const PlainText = "text";'),
});

const inspect = async (appearance?: "search" | "discography", selected = true) => {
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(
      createElement(FilterPill, {
        label: "Artists",
        selected,
        onPress: () => {},
        ...(appearance === undefined ? {} : { appearance }),
      }),
    );
  });
  const button = tree.root.findByType("button");
  const check = tree.root.findAll((node) => (node.type as unknown) === "check")[0];
  const [row, checkWrap] = tree.root
    .findAllByType("animatedView" as never)
    .map((view) => Object.assign({}, ...[view.props.style].flat(Infinity).filter(Boolean)));
  const labelStyle = Object.assign(
    {},
    ...[tree.root.findByType("text").props.style].flat(Infinity).filter(Boolean),
  );
  const style = Object.assign({}, ...button.props.style.flat(Infinity));
  const details = {
    background: style.backgroundColor,
    ink: labelStyle.color,
    check: check?.props.color,
    checkWidth: checkWrap?.width,
    checkOpacity: checkWrap?.opacity,
    moved: row.transform[0].translateX + 0,
    selected: button.props.accessibilityState.selected,
  };
  await act(() => tree.unmount());
  return details;
};

test("filter pills keep their accent choice by default and Search opts into neutral fill", async () => {
  assert.deepEqual(await inspect(), {
    background: "accent",
    ink: "on-accent",
    check: "on-accent",
    checkWidth: 24,
    checkOpacity: 1,
    moved: 0,
    selected: true,
  });
  assert.deepEqual(await inspect("search"), {
    background: "separator",
    ink: "foreground",
    check: "accent",
    checkWidth: 24,
    checkOpacity: 1,
    moved: 0,
    selected: true,
  });
  assert.deepEqual(await inspect("search", false), {
    background: "fill",
    ink: "secondary",
    check: "accent",
    checkWidth: 24,
    checkOpacity: 0,
    moved: -12,
    selected: false,
  });
});

test("Discography shows its single choice in neutral ink without a check", async () => {
  assert.deepEqual(await inspect("discography"), {
    background: "separator",
    ink: "foreground",
    check: undefined,
    checkWidth: undefined,
    checkOpacity: undefined,
    moved: 0,
    selected: true,
  });
  assert.deepEqual(await inspect("discography", false), {
    background: "fill",
    ink: "secondary",
    check: undefined,
    checkWidth: undefined,
    checkOpacity: undefined,
    moved: 0,
    selected: false,
  });
});
