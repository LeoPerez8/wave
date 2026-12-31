import { MOTION_MS } from "@wave/core";
import { Easing, withTiming, type SharedValue } from "react-native-reanimated";

import { motionDuration, timingConfig } from "@/motion/motionDuration";

/**
 * Sends a selection travel to 1 (selecting) or back to 0 from where it is, and says how long it
 * takes: the way back from half way takes half the time. All that starts in one commit stays in step.
 */
export const travelTo = (progress: SharedValue<number>, target: 0 | 1): number => {
  const duration = motionDuration(MOTION_MS.artworkSwap) * Math.abs(target - progress.get());
  progress.set(withTiming(target, { ...timingConfig(duration), easing: Easing.linear }));
  return duration;
};
