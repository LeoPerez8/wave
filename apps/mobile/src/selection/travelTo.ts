import { MOTION_MS } from "@wave/core";
import { Easing, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { motionDuration, timingConfig } from "@/motion/motionDuration";

/**
 * Sends a selection travel to 1 (selecting) or back to 0 from where it is, and calls [land] once the
 * UI thread has drawn it there: JS's own clock runs ahead of it while a screen mounts (#3358). The way
 * back from half way takes half the time. All that starts in one commit stays in step.
 */
export const travelTo = (progress: SharedValue<number>, target: 0 | 1, land?: () => void): void => {
  const duration = motionDuration(MOTION_MS.artworkSwap) * Math.abs(target - progress.get());
  progress.set(
    withTiming(target, { ...timingConfig(duration), easing: Easing.linear }, (finished) => {
      if (finished === true && land !== undefined) scheduleOnRN(land);
    }),
  );
};
