import type { ReactNode } from "react";
import Animated from "react-native-reanimated";

import { useDimming } from "@/motion/useDimming";

import { useIsSelecting } from "./selection";

/**
 * A screen's large title, which the selection's heading takes the place of (`SelectionChrome`):
 * unseen and untouchable while a list is selecting, since larger text makes it taller than the heading. It keeps
 * its room, so the list under it doesn't move, and only this view renders again.
 */
export function HiddenWhileSelecting({ children }: { children: ReactNode }) {
  const selecting = useIsSelecting();
  const fade = useDimming(selecting, 0);
  return (
    <Animated.View
      collapsable={false}
      importantForAccessibility={selecting ? "no-hide-descendants" : "auto"}
      pointerEvents={selecting ? "none" : "auto"}
      style={fade}
    >
      {children}
    </Animated.View>
  );
}
