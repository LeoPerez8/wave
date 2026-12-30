import { MOTION_MS } from "@wave/core";
import { useLayoutEffect, useRef } from "react";
import {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { motionDuration, timingConfig } from "./motionDuration";

export const EDITING_OPACITY = 0.45;

/** Keeps edit-mode dimming responsive while the control semantics change immediately. */
export function useDimming(dimmed: boolean) {
  const reduced = useReducedMotion();
  const target = dimmed ? EDITING_OPACITY : 1;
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
