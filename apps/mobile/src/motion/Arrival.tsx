import type { ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import Animated from "react-native-reanimated";

import { useReducedMotion } from "./motionDuration";
import { enterContent } from "./MotionSlot";
import { useArrival } from "./useArrival";

/**
 * What a read brings, in the place of its spinner or skeleton: it fades in when it comes after the
 * screen drew without it. Keep it mounted with no [children] while they load. What was there from
 * the first draw is drawn as it is, with nothing around it.
 */
export function Arrival({
  children,
  style,
  arrived: told,
}: {
  children?: ReactNode;
  /** Told by a caller whose own frame changes, mounting this again, as the content comes. */
  arrived?: boolean;
  /** The room it takes while it's wrapped. */
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const present = children != null && children !== false;
  const came = useArrival("content", present);
  const arrived = told ?? came;
  if (!present) return null;
  if (!arrived) return children;
  return (
    <Animated.View style={style} entering={reduced ? undefined : enterContent}>
      {children}
    </Animated.View>
  );
}
