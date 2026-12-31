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
const [{ MotionSlot, enterContent, leaveContent }] = await loadWithStubs<
  [typeof import("./MotionSlot.tsx")]
>([import.meta.resolve("./MotionSlot.tsx")], {
  ...nativeStubs(),
  // The phone's file: node would pick the browser's.
  "./slotOverflow": import.meta.resolve("./slotOverflow.android.ts"),
  "react-native-reanimated": stubModule(`
      export * from "${countingReanimated}";
      export { default } from "${countingReanimated}";
      export const LayoutAnimationConfig = ({ children }) => children;
    `),
});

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
    // The same content a pixel off, as rounding gives it while the slot moves (2.8125 px per dp).
    measure(52 - 1 / 2.8125);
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

test("a closed slot on Android still measures content that comes back (#3302)", async () => {
  let renderer!: ReactTestRenderer;
  await act(() => {
    renderer = create(createElement(MotionSlot, null, "text"));
  });
  try {
    const styles = renderer.root
      .findAll((node) => typeof node.type === "string" && Array.isArray(node.props.style))
      .flatMap((node) => node.props.style as { overflow?: string }[]);
    // In a "hidden" box of height 0, Yoga answers 0 for the content and the slot never reopens.
    assert.equal(styles.find((style) => style?.overflow)?.overflow, "scroll");
  } finally {
    await act(() => renderer.unmount());
  }
});

test("only content intersecting the window fades, even at a clipped edge", () => {
  resetTimedAnimations();
  const entering = { windowHeight: 640, targetGlobalOriginY: 640, targetHeight: 64 };
  const exiting = { windowHeight: 640, currentGlobalOriginY: -64, currentHeight: 64 };
  enterContent(entering);
  leaveContent(exiting);
  assert.equal(timedAnimations(), 0);
  enterContent({ ...entering, targetGlobalOriginY: 639 });
  leaveContent({ ...exiting, currentGlobalOriginY: -63 });
  assert.equal(timedAnimations(), 2);
  enterContent();
  leaveContent();
  assert.equal(timedAnimations(), 4);
});

test("content that moves its own height is followed no more once it has arrived", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const content = (ownHeight: boolean) => createElement(MotionSlot, { ownHeight }, "text");
  let renderer!: ReactTestRenderer;
  await act(() => {
    renderer = create(content(false));
  });
  const measure = (height: number) =>
    renderer.root
      .find((node) => typeof node.props.onLayout === "function" && typeof node.type === "string")
      .props.onLayout({ nativeEvent: { layout: { height } } });
  const frame = () =>
    (
      renderer.root
        .findAll((node) => typeof node.type === "string" && Array.isArray(node.props.style))
        .flatMap((node) => node.props.style as { height?: unknown }[])
        .at(1) as { height?: unknown }
    ).height;
  try {
    measure(100);
    await act(() => renderer.update(content(true)));
    resetTimedAnimations();
    measure(160);
    assert.equal(timedAnimations(), 1, "its arrival still opens the slot");
    t.mock.timers.tick(1000);
    for (const height of [180, 240, 420]) measure(height);
    assert.deepEqual([timedAnimations(), frame()], [1, "auto"]);
    await act(() => renderer.update(content(false)));
    assert.equal(frame(), 420, "it is held from where it is once it is followed again");
  } finally {
    await act(() => renderer.unmount());
  }
});
