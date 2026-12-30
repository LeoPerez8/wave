import { MOTION_MS } from "@wave/core";
import { useLayoutEffect, useRef } from "react";
import {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { motionDuration, timingConfig } from "./motionDuration";

const EDITING_OPACITY = 0.45;

/** Dims to [to], edit mode's dimming when left out, while the control semantics change at once. */
export function useDimming(dimmed: boolean, to = EDITING_OPACITY) {
  const reduced = useReducedMotion();
  const target = dimmed ? to : 1;
  const opacity = useSharedValue(target);
  const previous = useRef(dimmed);
  useLayoutEffect(() => {
    if (previous.current === dimmed) return;
    previous.current = dimmed;
    opacity.set(
      reduced ? target : withTiming(target, timingConfig(motionDuration(MOTION_MS.tabSwitch))),
    );
  }, [dimmed, opacity, reduced, target]);
  return useAnimatedStyle(() => ({ opacity: opacity.get() }));
}
