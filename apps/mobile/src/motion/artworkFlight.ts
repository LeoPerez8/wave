import { withTiming, type SharedValue } from "react-native-reanimated";

import { motionDuration, timingConfig } from "./motionDuration";
import type { artworkTransform } from "./measuredArtwork";

/** Starts the shared return flight from a measured frame to the artwork's resting bounds. */
export const animateArtworkReturn = (
  from: ReturnType<typeof artworkTransform>,
  x: SharedValue<number>,
  y: SharedValue<number>,
  sx: SharedValue<number>,
  sy: SharedValue<number>,
): void => {
  x.set(from.translateX);
  y.set(from.translateY);
  sx.set(from.scaleX);
  sy.set(from.scaleY);
  const duration = motionDuration(420);
  x.set(withTiming(0, timingConfig(duration)));
  y.set(withTiming(0, timingConfig(duration)));
  sx.set(withTiming(1, timingConfig(duration)));
  sy.set(withTiming(1, timingConfig(duration)));
};
