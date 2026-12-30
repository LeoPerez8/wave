import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";

import { useReducedMotion } from "@/motion/motionDuration";
import { enterContent, leaveContent } from "@/motion/MotionSlot";

/**
 * Where a share preview opens over the screen it was asked from: it fades in and out, unless a
 * flight [carries] it. Null children while none is open; keep it mounted.
 */
export function SharePreviewLayer({
  carries = false,
  children,
}: {
  carries?: boolean | undefined;
  children: ReactNode;
}) {
  const still = useReducedMotion() || carries;
  return (
    <LayoutAnimationConfig skipEntering>
      {children === null ? null : (
        <Animated.View
          style={StyleSheet.absoluteFill}
          entering={still ? undefined : enterContent}
          exiting={still ? undefined : leaveContent}
        >
          {children}
        </Animated.View>
      )}
    </LayoutAnimationConfig>
  );
}
