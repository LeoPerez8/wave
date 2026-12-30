import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import Animated, { interpolate, useAnimatedStyle } from "react-native-reanimated";

import { useFlightProgress } from "./FlightLayer";

/** What fades in during [window] of [flight]; there already without one. */
export function FlightFade({
  flight,
  window,
  fills = false,
  children,
}: {
  flight: string;
  window: readonly [number, number];
  /** Takes all the room its parent leaves. */
  fills?: boolean;
  children: ReactNode;
}) {
  const progress = useFlightProgress(flight, 1, true);
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), window, [0, 1], "clamp"),
  }));
  return <Animated.View style={[fills && styles.fills, style]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({ fills: { flex: 1 } });
