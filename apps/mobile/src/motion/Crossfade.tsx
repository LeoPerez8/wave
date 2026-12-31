import { MOTION_MS } from "@wave/core";
import type { ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  ReduceMotion,
} from "react-native-reanimated";
import { motionDuration, useReducedMotion } from "./motionDuration";

/**
 * Shows [children] and crossfades to new ones whenever [swapKey] changes: the
 * old ones fade out where they were, untouchable, while the new ones fade in
 * in their place. It mounts still (no fade on first show) and, with reduce
 * motion on, every change is a plain swap. A one-shot fade, never a loop, so
 * the glass chrome over it re-blurs only while it runs. Give [swapKey]
 * everything the children show (a mix tile's cover and caption).
 */
export function Crossfade({
  swapKey,
  children,
  duration = MOTION_MS.tileCrossfade,
  active = true,
  style,
  pointerEvents,
}: {
  swapKey: string;
  children: ReactNode;
  duration?: number;
  /** Whether it's in sight: out of it, a change just lands. */
  active?: boolean | undefined;
  style?: StyleProp<ViewStyle>;
  pointerEvents?: "none" | "box-none" | undefined;
}) {
  const still = useReducedMotion() || !active;
  return (
    <LayoutAnimationConfig skipEntering>
      <Animated.View
        key={swapKey}
        style={style}
        pointerEvents={pointerEvents}
        entering={
          still
            ? undefined
            : FadeIn.duration(motionDuration(duration)).reduceMotion(ReduceMotion.Never)
        }
        exiting={
          still
            ? undefined
            : FadeOut.duration(motionDuration(duration)).reduceMotion(ReduceMotion.Never)
        }
      >
        {children}
      </Animated.View>
    </LayoutAnimationConfig>
  );
}
