import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { countingReanimated, loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// #2237: the closed player stays drawn out of sight, so its first open doesn't record and upload
// the whole player between the tap and its frame. Hidden, it still takes no touch.
const loadNative = async (attributes: Record<string, boolean>) => {
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    expo: {
      getViewConfig: () => ({ validAttributes: attributes, directEventTypes: {} }),
    },
  });
  return loadWithStubs<
    [typeof import("./NativeVisibilitySurface.tsx"), typeof import("react-native-reanimated")]
  >([import.meta.resolve("./NativeVisibilitySurface.tsx"), countingReanimated], {
    "react-native": stubModule('export const Platform = { OS: "android" };'),
    expo: stubModule('export const requireNativeView = () => "WaveTabSurface";'),
    "react-native-reanimated": stubModule(
      `export { default, createAnimatedComponent, useAnimatedStyle, useAnimatedStyle as useAnimatedProps } from ${JSON.stringify(countingReanimated)};`,
    ),
  });
};

const renderHidden = async (
  attributes: Record<string, boolean>,
  drawsHidden: boolean | undefined,
) => {
  const [{ NativeVisibilitySurface }, { makeMutable }] = await loadNative(attributes);
  const value = makeMutable(1);
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(
      createElement(NativeVisibilitySurface, {
        value,
        boundary: 1,
        relation: "below",
        ...(drawsHidden === undefined ? {} : { drawsHidden }),
      }),
    );
  });
  const surface = tree.root.findByType("WaveTabSurface" as never);
  const { props } = surface;
  return { props, unmount: () => act(() => tree.unmount()) };
};

test("a surface drawn while hidden stays opaque out of sight and takes no touch", async () => {
  const { props, unmount } = await renderHidden({ presented: true, drawsHidden: true }, true);
  try {
    assert.equal(props.drawsHidden, true);
    assert.equal(props.animatedProps.presented, false);
    assert.equal(props.style[1].opacity, 1);
    assert.equal(props.style[1].pointerEvents, "none");
  } finally {
    await unmount();
  }
});

test("other surfaces still stop drawing while hidden", async () => {
  const tab = await renderHidden({ presented: true, drawsHidden: true }, undefined);
  try {
    assert.equal(tab.props.drawsHidden, undefined);
    assert.equal(tab.props.style[1].opacity, 0);
  } finally {
    await tab.unmount();
  }
});
