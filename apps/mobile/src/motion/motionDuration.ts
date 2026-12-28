import type { WithTimingConfig } from "react-native-reanimated";
export { useReducedMotion } from "react-native-reanimated";

// Canvas and non-native renderers use the design durations.
export const motionDuration = (ms: number) => ms;

export function layoutDuration(ms: number) {
  "worklet";
  return ms;
}

export function timingConfig(duration: number): WithTimingConfig {
  "worklet";
  return { duration };
}
