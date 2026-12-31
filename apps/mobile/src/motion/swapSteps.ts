import { Keyframe, ReduceMotion } from "react-native-reanimated";

interface Step {
  opacity: number;
  transform?: { scale: number }[];
}

/** What a view shows at each percentage of a swap. */
export interface SwapSteps {
  0: Step;
  100: Step;
  [at: number]: Step;
}

/** An entrance through [steps] in [ms]. */
export const swapSteps = (steps: SwapSteps, ms: number) =>
  new Keyframe({ ...steps }).duration(ms).reduceMotion(ReduceMotion.Never);
