import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const reanimated = stubModule(`
  export * from ${JSON.stringify(countingReanimated)};
  export { default } from ${JSON.stringify(countingReanimated)};
  import { useState } from ${JSON.stringify(import.meta.resolve("react"))};
  export const useDerivedValue = callback => {
    const [derived] = useState(() => ({ get: callback }));
    derived.get = callback;
    return derived;
  };
`);

const [{ TabFaces }, ui] = await loadWithStubs<
  [typeof import("./TabFaces.tsx"), typeof import("./uiTabSwitch.ts")]
>([import.meta.resolve("./TabFaces.tsx"), import.meta.resolve("./uiTabSwitch.ts")], {
  ...nativeStubs(),
  "react-native-reanimated": reanimated,
  "@/motion/motionDuration": stubModule(`
    export const layoutDuration = value => value * (globalThis.__tabFaceScale ?? 1);
    export const timingConfig = duration => ({ duration });
  `),
  "@/lib/timing": stubModule(
    `export const activeTiming = () => null; export const timingUiStarted = () => {};`,
  ),
});

test("tab faces crossfade as the UI thread selection changes", async () => {
  (globalThis as typeof globalThis & { __tabFaceScale: number }).__tabFaceScale = 0.5;
  let tree!: ReturnType<typeof create>;
  await act(() => {
    ui.tabSelection.seenTab.set("library");
    tree = create(
      createElement(TabFaces, {
        name: "library",
        native: false,
        lit: createElement("lit"),
        dim: createElement("dim"),
      }),
    );
  });
  const opacity = () =>
    tree.root
      .findAllByType("view" as never)
      .map((view) => Object.assign({}, ...view.props.style.flat(Infinity).filter(Boolean)).opacity);
  assert.deepEqual(opacity(), [1, 0]);
  await act(() => ui.tabSelection.seenTab.set("search"));
  assert.deepEqual(opacity(), [0, 1]);
  const durations = (globalThis as typeof globalThis & { __waveTimedDurations: number[] })
    .__waveTimedDurations;
  assert.equal(
    durations.at(-1),
    90,
    "the UI-thread fade follows the current Android animation scale",
  );
  await act(() => tree.unmount());
});

test("native tab faces follow the visible UI-thread tab before the router commits", async () => {
  (globalThis as typeof globalThis & { __tabFaceScale: number }).__tabFaceScale = 0;
  let tree!: ReturnType<typeof create>;
  await act(() => {
    ui.tabSelection.uiSwitching.set(true);
    ui.tabSelection.attachedOnUi.set(["library", "search"]);
    ui.tabSelection.committedTab.set("library");
    ui.tabSelection.seenTab.set("search");
    tree = create(
      createElement(TabFaces, {
        name: "search",
        native: true,
        lit: createElement("lit"),
        dim: createElement("dim"),
      }),
    );
  });
  assert.deepEqual(
    tree.root
      .findAllByType("view" as never)
      .map((view) => Object.assign({}, ...view.props.style.flat(Infinity).filter(Boolean)).opacity),
    [1, 0],
  );
  const durations = (globalThis as typeof globalThis & { __waveTimedDurations: number[] })
    .__waveTimedDurations;
  assert.equal(durations.at(-1), 0, "Android reduced motion removes the UI-thread fade");
  await act(() => tree.unmount());
  ui.tabSelection.uiSwitching.set(false);
});
