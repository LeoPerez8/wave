import assert from "node:assert/strict";
import test from "node:test";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const [{ visibleCellTransition }] = await loadWithStubs<
  [typeof import("./visibleCellTransition.ts")]
>([import.meta.resolve("./visibleCellTransition.ts")], {
  "@/motion/motionDuration": stubModule(
    "export const layoutDuration=ms=>ms;export const timingConfig=duration=>({duration})",
  ),
  "@wave/core": stubModule("export const MOTION_MS={skipIn:180}"),
  "react-native-reanimated": stubModule(
    "export const Easing={out:value=>value,exp:1};export const withTiming=(value,config)=>({value,config})",
  ),
});

const frame = (overrides: Record<string, number> = {}) => ({
  currentOriginX: 0,
  currentOriginY: 100,
  targetOriginX: 150,
  targetOriginY: 280,
  currentWidth: 180,
  targetWidth: 350,
  currentHeight: 220,
  targetHeight: 90,
  currentGlobalOriginY: 100,
  targetGlobalOriginY: 280,
  windowHeight: 800,
  ...overrides,
});

test("a visible playlist cell moves and resizes into its new layout", () => {
  const result = visibleCellTransition(frame() as never);
  assert.deepEqual(result.initialValues, { originX: 0, originY: 100, width: 180, height: 220 });
  assert.deepEqual(Object.keys(result.animations), ["originX", "originY", "width", "height"]);
  assert.equal((result.animations.width as unknown as { value: number }).value, 350);
  assert.equal((result.animations.height as unknown as { value: number }).value, 90);
});

test("a parked playlist cell does not fly through the viewport", () => {
  const result = visibleCellTransition(
    frame({ currentGlobalOriginY: 900, targetGlobalOriginY: 900 }) as never,
  );
  assert.deepEqual(result, { initialValues: {}, animations: {} });
});

test("an unchanged playlist cell does no animation work", () => {
  const result = visibleCellTransition(
    frame({ targetOriginX: 0, targetOriginY: 100, targetWidth: 180, targetHeight: 220 }) as never,
  );
  assert.deepEqual(result, { initialValues: {}, animations: {} });
});
