import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { countingReanimated, loadWithStubs, stubModule } from "../perf/renderHarness.ts";

test("the canvas loads Now Playing and hides inactive content without native view support", async () => {
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    expo: {
      getViewConfig() {
        throw new Error("Method not implemented.");
      },
    },
  });
  const [{ NativeVisibilitySurface }, { makeMutable }] = await loadWithStubs<
    [typeof import("./NativeVisibilitySurface.tsx"), typeof import("react-native-reanimated")]
  >([import.meta.resolve("./NativeVisibilitySurface.tsx"), countingReanimated], {
    "react-native": stubModule('export const Platform = { OS: "web" };'),
    expo: stubModule('export const requireNativeView = () => { throw new Error("native view"); };'),
    "react-native-reanimated": stubModule(
      `export { default, createAnimatedComponent, useAnimatedStyle, useAnimatedStyle as useAnimatedProps } from ${JSON.stringify(countingReanimated)};`,
    ),
  });
  const value = makeMutable(1);
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(
      createElement(NativeVisibilitySurface, {
        value,
        boundary: 0,
        relation: "above",
        handlesBack: true,
        onSurfaceBack: () => {},
      }),
    );
  });
  try {
    const { props } = tree.root.findByType("view" as never);
    assert.equal(props.animatedProps.importantForAccessibility, "auto");
    assert.equal(props.handlesBack, undefined);
    assert.equal(props.onSurfaceBack, undefined);
    value.set(0);
    assert.equal(props.animatedProps.importantForAccessibility, "no-hide-descendants");
    assert.equal(props.style[1].opacity, 0);
    assert.equal(props.style[1].pointerEvents, "none");
  } finally {
    await act(() => tree.unmount());
  }
});
