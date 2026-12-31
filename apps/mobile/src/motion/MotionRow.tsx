import type { ReactNode } from "react";
import Animated from "react-native-reanimated";

import { useReducedMotion } from "./motionDuration";
import { enterContent, leaveContent } from "./MotionSlot";
import { rowTransition } from "./rowTransition";

/**
 * A row of a short list that isn't recycled: it fades in and out, and closes up as another leaves.
 * Key it by what it shows, and put the list in a `MotionSlot`, which eases what's under it and
 * keeps the first rows still.
 */
export function MotionRow({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View
      layout={reduced ? undefined : rowTransition}
      entering={reduced ? undefined : enterContent}
      exiting={reduced ? undefined : leaveContent}
    >
      {children}
    </Animated.View>
  );
}
