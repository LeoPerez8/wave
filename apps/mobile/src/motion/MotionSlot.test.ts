import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ MotionSlot }] = await loadWithStubs<[typeof import("./MotionSlot.tsx")]>(
  [import.meta.resolve("./MotionSlot.tsx")],
  {
    ...nativeStubs(),
    "react-native-reanimated": stubModule(`
      export * from "${countingReanimated}";
      export { default } from "${countingReanimated}";
      export const LayoutAnimationConfig = ({ children }) => children;
    `),
  },
);

test("a slot mounts at rest, resizes once per change and retargets a closing gap", async () => {
  const content = (active: boolean) => createElement(MotionSlot, { active }, "text");
  let renderer!: ReactTestRenderer;
  await act(() => {
    renderer = create(content(true));
  });
  try {
    const measure = (height: number) =>
      renderer.root
        .find((node) => typeof node.props.onLayout === "function" && typeof node.type === "string")
        .props.onLayout({ nativeEvent: { layout: { height } } });
    resetTimedAnimations();
    measure(52);
    measure(52);
    assert.equal(timedAnimations(), 0);
    measure(0);
    assert.equal(timedAnimations(), 1);
    measure(72);
    measure(72);
    assert.equal(timedAnimations(), 2);
    await act(() => renderer.update(content(false)));
    measure(0);
    assert.equal(timedAnimations(), 2);
  } finally {
    await act(() => renderer.unmount());
  }
});
