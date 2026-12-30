import { MOTION_MS } from "@wave/core";
import type { ReactNode } from "react";
import Animated, { LayoutAnimationConfig, withTiming } from "react-native-reanimated";
import { CELL } from "@/catalog/grid";
import { ENTRY } from "./entry";
import { layoutDuration, timingConfig, useReducedMotion } from "./motionDuration";

const AWAY = CELL * 1.5;
const { ease, slideMs } = ENTRY;

const slide = (from: number, to: number, ms: number) => {
  "worklet";
  const duration = layoutDuration(ms);
  if (!duration) return { initialValues: {}, animations: {} };
  const timing = { ...timingConfig(duration), easing: ease };
  return {
    initialValues: { opacity: from ? 0 : 1, transform: [{ translateX: from }] },
    animations: {
      opacity: withTiming(to ? 0 : 1, timing),
      transform: [{ translateX: withTiming(to, timing) }],
    },
  };
};
const arrive = () => {
  "worklet";
  return slide(AWAY, 0, slideMs);
};
const leave = () => {
  "worklet";
  return slide(0, AWAY, MOTION_MS.tabSwitch);
};

/**
 * A control at a row's right end that comes and goes with what the row shows: it slides in from
 * the right edge as it fades, and leaves the same way, faster. Still on first show and with
 * animations off. Keep it mounted and pass no [children] to hide them; a new [swapKey] trades
 * one control for another.
 */
export function Appear({
  children,
  swapKey,
}: {
  children?: ReactNode;
  swapKey?: string | undefined;
}) {
  const reduced = useReducedMotion();
  return (
    <LayoutAnimationConfig skipEntering>
      {children != null && children !== false && (
        <Animated.View
          key={swapKey}
          entering={reduced ? undefined : arrive}
          exiting={reduced ? undefined : leave}
        >
          {children}
        </Animated.View>
      )}
    </LayoutAnimationConfig>
  );
}
