import { MOTION_MS } from "@wave/core";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, withTiming } from "react-native-reanimated";

import { layoutDuration, timingConfig } from "@/motion/motionDuration";

import { tabSelection } from "./uiTabSwitch";

const face = { alignItems: "center" as const, justifyContent: "center" as const, gap: 2 };

/** The highlight changes on the UI thread with the tab, without waiting for its navigation commit. */
export function TabFaces({
  name,
  native,
  lit,
  dim,
}: {
  name: string;
  native: boolean;
  lit: ReactNode;
  dim: ReactNode;
}) {
  const progress = useDerivedValue(() => {
    "worklet";
    // Capture the plain object in this mapper so Reanimated subscribes to every shared value it
    // reads. Shared values hidden behind a nested worklet aren't discovered as mapper inputs.
    const seen = tabSelection.seenTab.get();
    const shown =
      native && tabSelection.uiSwitching.get() && tabSelection.attachedOnUi.get().includes(seen)
        ? seen
        : native
          ? tabSelection.committedTab.get()
          : seen;
    return withTiming(shown === name ? 1 : 0, timingConfig(layoutDuration(MOTION_MS.tabSwitch)));
  });
  const litStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const dimStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.get() }));
  return (
    <>
      <Animated.View style={[face, litStyle]}>{lit}</Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, face, dimStyle]}>{dim}</Animated.View>
    </>
  );
}
