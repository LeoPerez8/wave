import { useLayoutEffect, useRef, type ReactNode } from "react";
import Animated, { interpolate, useAnimatedStyle, useSharedValue } from "react-native-reanimated";

import { useReducedMotion } from "@/motion/motionDuration";

import { useIsSelecting } from "./selection";
import { TRAVEL } from "./selectionTravel";
import { travelTo } from "./travelTo";

/**
 * A screen's large title, which the selection's heading takes the place of (`SelectionChrome`):
 * unseen and untouchable while a list is selecting, since larger text makes it taller than the heading. It keeps
 * its room, so the list under it doesn't move, and only this view renders again. It travels in step
 * with the heading, so the two are never seen at once.
 */
export function HiddenWhileSelecting({ children }: { children: ReactNode }) {
  const selecting = useIsSelecting();
  const reduced = useReducedMotion();
  const progress = useSharedValue(selecting ? 1 : 0);
  const last = useRef(selecting);
  useLayoutEffect(() => {
    if (last.current === selecting) return;
    last.current = selecting;
    const target = selecting ? 1 : 0;
    if (reduced) progress.set(target);
    else travelTo(progress, target);
  }, [selecting, reduced, progress]);
  const fade = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), TRAVEL.title, [1, 0], "clamp"),
  }));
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
