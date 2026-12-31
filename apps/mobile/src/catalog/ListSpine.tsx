import { StyleSheet } from "react-native";
import { MOTION_MS } from "@wave/core";
import Animated, { LayoutAnimationConfig, withTiming } from "react-native-reanimated";

import type { Spine } from "@/library/useSpine";
import { ENTRY } from "@/motion/entry";
import { layoutDuration, timingConfig } from "@/motion/motionDuration";
import { leaveContent } from "@/motion/MotionSlot";

import { AlphabetSpine } from "./AlphabetSpine";
import { grid } from "./grid";

/** An index comes in from the edge it stands by. */
const enterSpine = () => {
  "worklet";
  const duration = layoutDuration(MOTION_MS.skipIn);
  if (!duration) return { initialValues: {}, animations: {} };
  const timing = { ...timingConfig(duration), easing: ENTRY.ease };
  return {
    initialValues: { opacity: 0, transform: [{ translateX: grid.spine }] },
    animations: {
      opacity: withTiming(1, timing),
      transform: [{ translateX: withTiming(0, timing) }],
    },
  };
};

/** A list's A–Z [spine], coming in from its edge, and fading as an order without letters or a search takes it away. */
export function ListSpine({ spine }: { spine: Spine | undefined }) {
  return (
    <LayoutAnimationConfig skipEntering>
      {spine?.show && (
        <Animated.View
          pointerEvents="box-none"
          style={StyleSheet.absoluteFill}
          entering={enterSpine}
          exiting={leaveContent}
        >
          <AlphabetSpine
            entries={spine.entries}
            onJump={spine.onJump}
            topRow={spine.topRow}
            headHeight={spine.headHeight}
            scroll={spine.scroll}
          />
        </Animated.View>
      )}
    </LayoutAnimationConfig>
  );
}
