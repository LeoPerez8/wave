import { MOTION_MS } from "@wave/core";
import type { ReactNode } from "react";
import Animated, {
  Keyframe,
  LayoutAnimationConfig,
  ReduceMotion,
  useReducedMotion,
} from "react-native-reanimated";
import { CELL } from "@/catalog/grid";
import { ENTRY } from "./entry";

const AWAY = { opacity: 0, transform: [{ translateX: CELL * 1.5 }] };
const THERE = { opacity: 1, transform: [{ translateX: 0 }] };

const arrive = new Keyframe({ 0: AWAY, 100: { ...THERE, easing: ENTRY.ease } })
  .duration(ENTRY.slideMs)
  .reduceMotion(ReduceMotion.Never);
const leave = new Keyframe({ 0: THERE, 100: { ...AWAY, easing: ENTRY.ease } })
  .duration(MOTION_MS.tabSwitch)
  .reduceMotion(ReduceMotion.Never);

/**
 * A control at a row's right end that comes and goes with what the row shows: it slides in from
 * the right edge as it fades, and leaves the same way, faster. Still on first show and with
 * reduce motion on. Keep it mounted and pass no [children] to hide them; a new [swapKey] trades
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
