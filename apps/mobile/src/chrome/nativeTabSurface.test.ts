import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  mappingReanimated,
  uiFrame,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ NativeTabTarget, NativeTabSurface }, ui] = await loadWithStubs<
  [typeof import("./NativeTabSurface.tsx"), typeof import("./uiTabSwitch.ts")]
>(
  [import.meta.resolve("./NativeTabSurface.tsx"), import.meta.resolve("./uiTabSwitch.ts")],
  {
    ...nativeStubs(),
    expo: stubModule('export const requireNativeView = () => "surface"'),
    "react-native-reanimated":
      stubModule(`export {default, createAnimatedComponent, makeMutable, useAnimatedProps} from ${JSON.stringify(mappingReanimated)};
    export const useEvent = handler => handler;`),
    "react-native-worklets": stubModule("export const scheduleOnRN = (fn,...args) => fn(...args);"),
    "@/lib/timing": stubModule(
      "export const activeTiming = () => null; export const timingUiStarted = () => {};",
    ),
    "@/lib/memoryWarnings": stubModule("export const onMemoryWarning = () => () => {};"),
    "@/native/waveAccount": stubModule("export const WaveAccount = {};"),
  },
  { worklets: true },
);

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
    uiFrame();
    assert.deepEqual(visible(), [true, false, false]);
    targets[1]!.props.onAccessibilityAction({ actionName: "activate" });
    uiFrame();
    assert.deepEqual(visible(), [false, true, false]);
    assert.deepEqual(selected(), visible());
    targets[1]!.props.onAccessibilityAction({ actionName: "editTabBar" });
    assert.deepEqual(actions, ["editTabBar"]);
    ui.committedTab.set("library");
    uiFrame();
    targets[0]!.props.onAccessibilityAction({ actionName: "activate" });
    uiFrame();
    assert.deepEqual(visible(), [true, false, false]);
    assert.deepEqual(selected(), visible());
    targets[2]!.props.onAccessibilityAction({ actionName: "activate" });
    uiFrame();
    assert.deepEqual(selected(), visible());
    ui.committedTab.set("artists");
    uiFrame();
    assert.deepEqual(visible(), [false, false, true]);
    assert.deepEqual(selected(), visible());
  } finally {
    await act(() => tree.unmount());
  }
});

const pages = (...names: string[]) =>
  createElement(
    Fragment,
    null,
    ...names.map((name) => createElement(NativeTabSurface, { key: name, name })),
  );

test("Library mounted on its first visit steps aside on the Home tap before JS commits", async () => {
  ui.followUiTabSwitch(true, true);
  ui.committedTab.set("index");
  ui.seenTab.set("index");
  ui.attachedOnUi.set(["index"]);
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(pages("index"));
  });
  try {
    uiFrame();
    ui.activateTab("library");
    ui.committedTab.set("library");
    ui.attachedOnUi.set(["index", "library"]);
    await act(() => tree.update(pages("index", "library")));
    uiFrame();
    const surfaces = tree.root.findAllByType("surface" as never);
    const visible = () => surfaces.map((item) => item.props.animatedProps.presented);
    ui.activateTab("index");
    uiFrame();
    assert.deepEqual(visible(), [true, false]);
    ui.committedTab.set("index");
    uiFrame();
    assert.deepEqual(visible(), [true, false]);
  } finally {
    await act(() => tree.unmount());
  }
});
