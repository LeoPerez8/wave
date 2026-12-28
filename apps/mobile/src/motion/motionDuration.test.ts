import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { countingReanimated, loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

test("Android changes both layout timings and JS deadlines once per foreground", async () => {
  const glass = stubModule(`
    export let reads = 0;
    let scale = 0;
    export const WaveGlass = { animatorDurationScale: () => { reads++; return scale; } };
    let notify;
    export const AppState = { addEventListener: (_, listener) => { notify = listener; } };
    export const resume = next => { scale = next; notify("active"); };
  `);
  const android = import.meta.resolve("./motionDuration.android.ts");
  const [system, { motionDuration }, { MotionSlot, enterContent, leaveContent }] =
    await loadWithStubs<
      [
        { reads: number; resume(scale: number): void },
        typeof import("./motionDuration.android.ts"),
        typeof import("./MotionSlot.tsx"),
      ]
    >([glass, android, import.meta.resolve("./MotionSlot.tsx")], {
      "@/glass/waveGlass": glass,
      "@/motion/motionDuration": android,
      "react-native": stubModule(
        `export { AppState } from "${glass}"; export const View = "view";`,
      ),
      "react-native-reanimated": stubModule(`
      export * from "${countingReanimated}";
      export { default } from "${countingReanimated}";
      export const useReducedMotion = () => true;
      export const ReduceMotion = { Never: "never" };
      export const withTiming = (target, {duration, reduceMotion}) =>
        reduceMotion === "never" ? { target, duration } : target;
    `),
    });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(MotionSlot, {}, "text"));
  });
  const measure = (height: number) =>
    tree.root
      .findByProps({ collapsable: false })
      .props.onLayout({ nativeEvent: { layout: { height } } });
  const frameHeight = () => tree.root.findAllByType("view" as never)[0]!.props.style[1].height;
  try {
    measure(48);
    measure(60);
    assert.equal(frameHeight(), 60);
    assert.equal(system.reads, 1);
    await act(() => system.resume(0.5));
    assert.equal(frameHeight(), 60);
    measure(80);
    assert.deepEqual(frameHeight(), { target: 80, duration: 120 });
    assert.deepEqual(enterContent().animations.opacity, { target: 1, duration: 90 });
    assert.deepEqual(leaveContent().animations.opacity, { target: 0, duration: 60 });
    assert.equal(motionDuration(240), 120);
    await act(() => system.resume(2));
    assert.deepEqual(enterContent().animations.opacity, { target: 1, duration: 360 });
    assert.equal(motionDuration(240), 480);
    await act(() => system.resume(0));
    assert.equal(frameHeight(), 80);
    measure(32);
    assert.equal(frameHeight(), 32);
    assert.deepEqual(enterContent().initialValues, {});
    assert.deepEqual(leaveContent().initialValues, {});
    assert.equal(motionDuration(240), 0);
    assert.equal(system.reads, 4);
  } finally {
    await act(() => tree.unmount());
  }
});
