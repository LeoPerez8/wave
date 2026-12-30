import { useReducedMotion } from "@/motion/motionDuration";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { LayoutAnimationConfig } from "react-native-reanimated";
import Animated from "react-native-reanimated";
import { StyleSheet } from "react-native";

import { LyricCardPreview } from "./LyricCardPreview";
import { useLyricCard } from "./lyricCard";

/**
 * The lyrics card's preview while one is open (`openLyricCard`), over Now
 * Playing. The preview and its card (and Skia with them) load the first time
 * one opens.
 */
export function LyricCardLayer() {
  const content = useLyricCard();
  const reduced = useReducedMotion();
  return (
    <LayoutAnimationConfig skipEntering>
      {content === null ? null : (
        <Animated.View
          style={StyleSheet.absoluteFill}
          entering={reduced ? undefined : enterContent}
          exiting={reduced ? undefined : leaveContent}
        >
          <LyricCardPreview content={content} />
        </Animated.View>
      )}
    </LayoutAnimationConfig>
  );
}
