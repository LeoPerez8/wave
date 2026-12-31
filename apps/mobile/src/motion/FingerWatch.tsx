import { LONG_PRESS_SLOP_DP } from "@wave/core";
import type { ReactNode } from "react";
import { View } from "react-native";
import {
  GestureDetector,
  GestureStateManager,
  useManualGesture,
} from "react-native-gesture-handler";
import { useSharedValue } from "react-native-reanimated";

import { fingerLeftAt } from "./fingerLeft";

/**
 * Tells the UI thread when a finger leaves the place it landed on (`fingerLeftAt`), so a hold it
 * counts by itself never shows for a finger already gone (#3358). It never activates: every other
 * gesture and press below works as if it weren't there.
 */
export function FingerWatch({ children }: { children: ReactNode }) {
  const landed = useSharedValue({ x: 0, y: 0 });
  const gesture = useManualGesture({
    onTouchesDown: (event) => {
      "worklet";
      const finger = event.changedTouches[0];
      if (event.numberOfTouches === 1 && finger !== undefined)
        landed.set({ x: finger.absoluteX, y: finger.absoluteY });
    },
    onTouchesMove: (event) => {
      "worklet";
      const finger = event.changedTouches[0];
      if (finger === undefined) return;
      const { x, y } = landed.get();
      if (Math.hypot(finger.absoluteX - x, finger.absoluteY - y) <= LONG_PRESS_SLOP_DP) return;
      fingerLeftAt.set(performance.now());
      // Nothing more of this touch matters here.
      GestureStateManager.fail(event.handlerTag);
    },
    onTouchesUp: (event) => {
      "worklet";
      fingerLeftAt.set(performance.now());
      if (event.numberOfTouches === 0) GestureStateManager.fail(event.handlerTag);
    },
    onTouchesCancel: () => {
      "worklet";
      fingerLeftAt.set(performance.now());
    },
  });
  return (
    <GestureDetector gesture={gesture}>
      <View style={{ flex: 1 }} collapsable={false}>
        {children}
      </View>
    </GestureDetector>
  );
}
