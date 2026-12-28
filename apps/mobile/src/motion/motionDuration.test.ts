import assert from "node:assert/strict";
import { test } from "node:test";
import { countingReanimated, loadWithStubs, stubModule } from "../perf/renderHarness.ts";

test("Android changes both layout timings and JS deadlines once per foreground", async () => {
  const glass = stubModule(`
    export let reads = 0;
    let scale = 0.5;
    export const WaveGlass = { animatorDurationScale: () => { reads++; return scale; } };
    let notify;
    export const AppState = { addEventListener: (_, listener) => { notify = listener; } };
    export const resume = next => { scale = next; notify("active"); };
  `);
  const android = import.meta.resolve("./motionDuration.android.ts");
  const [system, { motionDuration }, { enterContent, leaveContent }] = await loadWithStubs<
    [
      { reads: number; resume(scale: number): void },
      typeof import("./motionDuration.android.ts"),
      typeof import("./MotionSlot.tsx"),
    ]
  >([glass, android, import.meta.resolve("./MotionSlot.tsx")], {
    "@/glass/waveGlass": glass,
    "@/motion/motionDuration": android,
    "react-native": stubModule(`export { AppState } from "${glass}"; export const View = "view";`),
    "react-native-reanimated": stubModule(`
      export * from "${countingReanimated}";
      export { default } from "${countingReanimated}";
      export const withTiming = (_, {duration}) => duration;
    `),
  });
  assert.equal(enterContent().animations.opacity, 90);
  assert.equal(leaveContent().animations.opacity, 60);
  assert.equal(motionDuration(240), 120);
  assert.equal(system.reads, 1);
  system.resume(2);
  assert.equal(enterContent().animations.opacity, 360);
  assert.equal(motionDuration(240), 480);
  system.resume(0);
  assert.deepEqual(enterContent().initialValues, {});
  assert.deepEqual(leaveContent().initialValues, {});
  assert.equal(motionDuration(240), 0);
  assert.equal(system.reads, 3);
});
