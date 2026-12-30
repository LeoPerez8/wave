import { useReducedMotion } from "@/motion/motionDuration";
import { useAnimatedStyle } from "react-native-reanimated";

import {
  miniPlayerExpansionActive,
  miniPlayerExpansionRects,
  nowPlayingExpansionRects,
  sheetHeight,
  sheetOffset,
  type PlayerExpansionPart,
} from "./sheet";
import { PLAYER_PART_AT_REST, playerExpansionTransform } from "./playerExpansionGeometry";

/**
 * Uses the sheet's own UI-thread spring as progress, so covers and controls never lag the finger.
 * With no expansion on, the part is told its resting place: Reanimated keeps the last value of a
 * property a style stops returning, which left the credits and controls where the mini player's
 * close had put them (#3265).
 */
export function usePlayerExpansionStyle(part: PlayerExpansionPart) {
  const reduceMotion = useReducedMotion();
  const source = miniPlayerExpansionRects[part];
  const target = nowPlayingExpansionRects[part];
  return useAnimatedStyle(() => {
    const height = sheetHeight.get();
    const offset = sheetOffset.get();
    const frame =
      reduceMotion || !miniPlayerExpansionActive.get()
        ? null
        : playerExpansionTransform(
            source.get(),
            target.get(),
            height > 0 ? 1 - offset / height : 1,
            offset,
          );
    const { translateX, translateY, scaleX, scaleY } = frame ?? PLAYER_PART_AT_REST;
    return { transform: [{ translateX }, { translateY }, { scaleX }, { scaleY }] };
  });
}
