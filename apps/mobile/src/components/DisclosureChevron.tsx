import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import { MOTION_MS } from "@wave/core";
import { useEffect } from "react";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";

/** The arrow of a row that opens in place: it turns over as the row opens, and back. */
export function DisclosureChevron({
  expanded,
  color,
  size = 20,
  strokeWidth = 1.5,
}: {
  expanded: boolean;
  color: string;
  size?: number;
  strokeWidth?: number;
}) {
  const reduced = useReducedMotion();
  const rotation = useSharedValue(expanded ? 1 : 0);
  useEffect(() => {
    rotation.set(
      withTiming(expanded ? 1 : 0, {
        ...timingConfig(reduced ? 0 : motionDuration(MOTION_MS.tabSwitch)),
        easing: Easing.out(Easing.cubic),
      }),
    );
  }, [expanded, reduced, rotation]);
  const turned = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.get() * 180}deg` }],
  }));
  return (
    <Animated.View style={turned}>
      <IconChevronDown size={size} color={color} strokeWidth={strokeWidth} />
    </Animated.View>
  );
}
