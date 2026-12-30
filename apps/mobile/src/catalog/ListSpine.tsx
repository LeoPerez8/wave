import { StyleSheet } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";

import type { Spine } from "@/library/useSpine";
import { enterContent, leaveContent } from "@/motion/MotionSlot";

import { AlphabetSpine } from "./AlphabetSpine";

/** A list's A–Z [spine], fading as an order without letters or a search takes it away. */
export function ListSpine({ spine }: { spine: Spine | undefined }) {
  return (
    <LayoutAnimationConfig skipEntering>
      {spine?.show && (
        <Animated.View
          pointerEvents="box-none"
          style={StyleSheet.absoluteFill}
          entering={enterContent}
          exiting={leaveContent}
        >
          <AlphabetSpine
            backdropId={spine.backdropId}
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
