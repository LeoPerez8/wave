import { useReducedMotion } from "@/motion/motionDuration";
import { useIsFocused } from "expo-router";
import type { ReactNode } from "react";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";

import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { useIsSelecting } from "@/selection/selection";
import { SelectionChrome } from "@/selection/SelectionChrome";

/** Swap only the floating controls. The navigator and its list stay mounted underneath. */
export function SelectionLayer({
  backdropId,
  children,
}: {
  backdropId: string;
  children?: ReactNode;
}) {
  const selecting = useIsSelecting();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const moving = focused && !reduced;
  return (
    <LayoutAnimationConfig skipEntering skipExiting>
      <Animated.View
        key={selecting ? "selection" : "navigation"}
        className="absolute inset-0"
        pointerEvents="box-none"
        entering={moving ? enterContent : undefined}
        exiting={moving ? leaveContent : undefined}
      >
        {selecting ? <SelectionChrome backdropId={backdropId} /> : children}
      </Animated.View>
    </LayoutAnimationConfig>
  );
}
