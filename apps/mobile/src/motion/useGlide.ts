import { useLayoutEffect, useRef } from "react";
import { useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";

import { motionDuration, timingConfig, useReducedMotion } from "./motionDuration";
import { easeOutExpo } from "@/motion/easeOutExpo";

/**
 * [value] on the UI thread, easing to each new one in [ms] from wherever it is: a ring or a marker
 * that slides to what was chosen. It opens on the first one, and Remove animations lands each.
 */
export function useGlide(value: number, ms: number): SharedValue<number> {
  const reduced = useReducedMotion();
  const at = useSharedValue(value);
  const goal = useRef(value);
  useLayoutEffect(() => {
    if (goal.current === value) return;
    goal.current = value;
    at.set(
      reduced
        ? value
        : withTiming(value, {
            ...timingConfig(motionDuration(ms)),
            easing: easeOutExpo,
          }),
    );
  }, [value, ms, reduced, at]);
  return at;
}
