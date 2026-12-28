import { useReducedMotion } from "@/motion/motionDuration";
import type { ReactNode } from "react";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";
import { enterContent, leaveContent } from "@/motion/MotionSlot";

/** The empty message replaces the whole viewport under the title, including Find and Play. */
export function FavoritesBody({ empty, children }: { empty: boolean; children?: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <LayoutAnimationConfig skipEntering>
      <Animated.View
        className="flex-1"
        key={empty ? "empty" : "list"}
        entering={reduced ? undefined : enterContent}
        exiting={reduced ? undefined : leaveContent}
      >
        {children}
      </Animated.View>
    </LayoutAnimationConfig>
  );
}
