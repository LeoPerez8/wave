import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// A Settings switch (#1681): the whole row toggles it, TalkBack hears one switch with its
// state, and its off state is drawn in Core's switch tokens so it shows on every ground.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ SettingsSwitch }] = await loadWithStubs<[typeof import("./SettingsSwitch.tsx")]>(
  [import.meta.resolve("./SettingsSwitch.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(`
      export const Text = "text", View = "view", Pressable = "pressable", Switch = "switch";
      export const StyleSheet = { hairlineWidth: 1, absoluteFill: {}, create: styles => styles };
      export const useWindowDimensions = () => ({ width: 400, height: 800 });
      export const AppState = { currentState: "active", addEventListener: () => ({ remove() {} }) };
    `),
    // Each token reads as its own name, so the test sees which token draws what.
    "@/theme/useThemeColor": stubModule(`
      export const useThemeColor = token => Array.isArray(token) ? token : token;
    `),
  },
);

const drawn = (props: Parameters<typeof SettingsSwitch>[0]): ReactTestRenderer => {
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(SettingsSwitch, props));
  });
  return renderer!;
};

/** The elements TalkBack stops on: a native switch, or anything given a role, unless hidden. */
const announced = (renderer: ReactTestRenderer): ReactTestInstance[] =>
  renderer.root.findAll(
    (node) =>
      typeof node.type === "string" &&
      (node.type === "switch" || node.props.accessibilityRole !== undefined) &&
      node.props.importantForAccessibility !== "no-hide-descendants",
  );

const label = (renderer: ReactTestRenderer): ReactTestInstance =>
  renderer.root.find((node) => node.type === "text" && node.props.children === "Crossfade");

/** Presses [node] as a finger would: the nearest press handler up from it runs. */
const tap = (node: ReactTestInstance): void => {
  let at: ReactTestInstance | null = node;
  while (at !== null && typeof at.props.onPress !== "function") at = at.parent;
  assert.ok(at !== null, "something above it takes the press");
  act(() => (at.props.onPress as (event: unknown) => void)({ nativeEvent: {} }));
};

test("tapping a switch row's label toggles it", () => {
  const changes: boolean[] = [];
  const off = drawn({ label: "Crossfade", value: false, onValueChange: (v) => changes.push(v) });
  tap(label(off));
  act(() => off.unmount());
  const on = drawn({ label: "Crossfade", value: true, onValueChange: (v) => changes.push(v) });
  tap(label(on));
  assert.match(label(on).props.className, /text-body/);
  act(() => on.unmount());
  assert.deepEqual(changes, [true, false]);
});

test("TalkBack hears one switch, named by its label, with its state", () => {
  for (const value of [false, true]) {
    const renderer = drawn({ label: "Crossfade", value, onValueChange: () => {} });
    const stops = announced(renderer);
    assert.equal(stops.length, 1);
    assert.equal(stops[0]!.props.accessibilityRole, "switch");
    assert.equal(stops[0]!.props.accessibilityLabel, "Crossfade");
    assert.equal(stops[0]!.props.accessibilityState.checked, value);
    act(() => renderer.unmount());
  }
});

test("a disabled switch row takes no press and says it's unavailable", () => {
  const renderer = drawn({
    label: "Crossfade",
    value: false,
    disabled: true,
    onValueChange: () => {},
  });
  const [row] = announced(renderer);
  assert.equal(row!.props.accessibilityState.disabled, true);
  assert.equal(row!.props.disabled, true);
  act(() => renderer.unmount());
});

test("off, the switch is drawn in Core's off tokens; on, in its on tokens", () => {
  const off = drawn({ label: "Crossfade", value: false, onValueChange: () => {} });
  const offSwitch = off.root.findByType("switch" as never);
  assert.equal(offSwitch.props.trackColor.false, "tertiary");
  assert.equal(offSwitch.props.thumbColor, "secondary");
  act(() => off.unmount());
  const on = drawn({ label: "Crossfade", value: true, onValueChange: () => {} });
  const onSwitch = on.root.findByType("switch" as never);
  assert.equal(onSwitch.props.trackColor.true, "accent");
  assert.equal(onSwitch.props.thumbColor, "foreground");
  act(() => on.unmount());
});
