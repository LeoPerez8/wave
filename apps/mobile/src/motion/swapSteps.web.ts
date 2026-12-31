import { Easing, FadeIn, Keyframe, ReduceMotion } from "react-native-reanimated";

import type { SwapSteps } from "./swapSteps";

/**
 * The canvas's: once a `Keyframe` entrance ends, Reanimated's web layer takes the view out of the
 * layout, which only what leaves can stand. What comes in fades with a preset, without its growth.
 */
export const swapSteps = (steps: SwapSteps, ms: number) => {
  if (steps[100].opacity !== 1)
    return new Keyframe({ ...steps }).duration(ms).reduceMotion(ReduceMotion.Never);
  const waits =
    Object.keys(steps)
      .map(Number)
      .filter((at) => at > 0 && at < 100)[0] ?? 0;
  return FadeIn.delay((ms * waits) / 100)
    .duration((ms * (100 - waits)) / 100)
    .easing(Easing.linear)
    .reduceMotion(ReduceMotion.Never);
};
