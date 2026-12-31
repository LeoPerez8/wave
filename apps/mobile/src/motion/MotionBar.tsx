import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useRef } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { motionDuration, timingConfig, useReducedMotion } from "./motionDuration";

/**
 * A progress bar that eases to each new [fraction]. Growth reported during a move waits for it to
 * end, so frequent ticks never restart it; a bar that shrinks (another run) goes back at once.
 */
export function MotionBar({
  fraction,
  height,
  rounded = false,
  track = "bg-separator",
}: {
  fraction: number;
  height: number;
  rounded?: boolean;
  /** The class of the ground it fills. */
  track?: string;
}) {
  const reduced = useReducedMotion();
  const fill = useSharedValue(fraction);
  const target = useRef(fraction);
  const latest = useRef(fraction);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const move = useCallback(
    function next(): void {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
      if (target.current === latest.current) return;
      target.current = latest.current;
      const duration = motionDuration(MOTION_MS.skipIn);
      fill.set(withTiming(target.current, timingConfig(duration)));
      timer.current = setTimeout(() => {
        timer.current = null;
        next();
      }, duration);
    },
    [fill],
  );
  useLayoutEffect(() => {
    latest.current = fraction;
    if (reduced) {
      target.current = fraction;
      fill.set(fraction);
    } else if (timer.current === null || fraction < target.current) move();
  }, [fill, fraction, reduced, move]);
  useLayoutEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: `${Math.round(Math.min(1, fill.get()) * 1000) / 10 - 100}%` as const },
    ],
  }));
  const round = rounded ? "rounded-full" : "";
  return (
    <View className={`overflow-hidden ${track} ${round}`} style={{ height }}>
      <Animated.View className={`bg-accent ${round}`} style={[{ height }, style]} />
    </View>
  );
}
