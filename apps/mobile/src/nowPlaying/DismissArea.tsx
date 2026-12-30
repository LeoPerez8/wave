import type { ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { useSharedValue } from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { heldTouchFree } from "@/motion/heldTouchFree";

import { useReducedMotion } from "@/motion/motionDuration";

import { sheetTravel } from "./playerMorph";
import { releaseNowPlayingOnUi, sheetOffset } from "./sheet";

/** Downward travel before the drag takes over from a tap, in dp. */
const DRAG_SLOP = CELL * 1.5;

/**
 * Part of Now Playing that drags the sheet down to dismiss it. Lists sit
 * outside it so they keep their own scrolling; controls inside it (the
 * scrubber) win when they claim the touch first.
 */
export function DismissArea({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const start = useSharedValue(0);
  const still = useReducedMotion();
  // A long-pressed finger slides onto its menu's entries; it doesn't drag the sheet.
  const pan = usePanGesture({
    enabled: heldTouchFree,
    // Only a drag down claims the touch; up never does.
    activeOffsetY: [-1_000_000, DRAG_SLOP],
    failOffsetX: [-DRAG_SLOP * 2, DRAG_SLOP * 2],
    onActivate: () => {
      "worklet";
      start.set(sheetOffset.get());
    },
    onUpdate: (event) => {
      "worklet";
      sheetOffset.set(Math.max(0, start.get() + sheetTravel(event.translationY, still)));
    },
    onDeactivate: (event) => {
      "worklet";
      // It settles from here, on the UI thread; JS follows (#1604).
      releaseNowPlayingOnUi(
        Math.max(0, start.get() + sheetTravel(event.translationY, still)),
        sheetTravel(event.velocityY, still),
      );
    },
  });
  return (
    <GestureDetector gesture={pan}>
      <View style={style}>{children}</View>
    </GestureDetector>
  );
}
