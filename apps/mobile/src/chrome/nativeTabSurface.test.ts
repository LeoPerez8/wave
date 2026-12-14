import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ NativeTabTarget, NativeTabSurface }, ui] = await loadWithStubs<
  [typeof import("./NativeTabSurface.tsx"), typeof import("./uiTabSwitch.ts")]
>([import.meta.resolve("./NativeTabSurface.tsx"), import.meta.resolve("./uiTabSwitch.ts")], {
  ...nativeStubs(),
  expo: stubModule('export const requireNativeView = () => "surface"'),
  "react-native-reanimated":
    stubModule(`export {default, createAnimatedComponent, makeMutable, useAnimatedStyle as useAnimatedProps} from ${JSON.stringify(countingReanimated)};
    export const useEvent = handler => handler;`),
  "react-native-worklets": stubModule("export const scheduleOnRN = (fn,...args) => fn(...args);"),
  "@/lib/timing": stubModule(
    "export const activeTiming = () => null; export const timingUiStarted = () => {};",
  ),
  "@/lib/memoryWarnings": stubModule("export const onMemoryWarning = () => () => {};"),
  "@/native/waveAccount": stubModule("export const WaveAccount = {};"),
});

test("TalkBack selects only the presented tab, including a first visit waiting on the router", async () => {
  ui.followUiTabSwitch(true, true);
  ui.committedTab.set("index");
  ui.seenTab.set("index");
  ui.attachedOnUi.set(["index", "library"]);
  const actions: string[] = [];
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(
      createElement(
        Fragment,
        null,
        ...(["index", "library", "artists"] as const).flatMap((name) => [
          createElement(NativeTabTarget, {
            key: name,
            name,
            activate: () => ui.activateTab(name),
            action: (id) => actions.push(id),
          }),
          createElement(NativeTabSurface, { key: name + "-surface", name }),
        ]),
      ),
    );
  });
  try {
    const targets = tree.root.findAllByType("view" as never);
    const surfaces = tree.root.findAllByType("surface" as never);
    const selected = () =>
      targets.map((item) => item.props.animatedProps.accessibilityState.selected);
    const visible = () => surfaces.map((item) => item.props.animatedProps.presented);
    targets[1]!.props.onAccessibilityAction({ actionName: "activate" });
    assert.deepEqual(visible(), [false, true, false]);
    assert.deepEqual(selected(), visible());
    targets[1]!.props.onAccessibilityAction({ actionName: "editTabBar" });
    assert.deepEqual(actions, ["editTabBar"]);
    ui.committedTab.set("library");
    targets[2]!.props.onAccessibilityAction({ actionName: "activate" });
    assert.deepEqual(selected(), visible());
    ui.committedTab.set("artists");
    assert.deepEqual(visible(), [false, false, true]);
    assert.deepEqual(selected(), visible());
  } finally {
    await act(() => tree.unmount());
  }
});
