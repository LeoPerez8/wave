// Canvas and non-native renderers use the design durations.
export const motionDuration = (ms: number) => ms;

export function layoutDuration(ms: number) {
  "worklet";
  return ms;
}
