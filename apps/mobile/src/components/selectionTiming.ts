import { MOTION_MS } from "@wave/core";
import { type EasingFunction } from "react-native-reanimated";

import { motionDuration, timingConfig } from "@/motion/motionDuration";

/** The shared timing for a selected control's label and fill. */
export const selectionTiming = (reduced: boolean, easing: EasingFunction) => ({
  ...timingConfig(reduced ? 0 : motionDuration(MOTION_MS.tabSwitch)),
  easing,
});
