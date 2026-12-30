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
import { playerExpansionTransform } from "./playerExpansionGeometry";

/** Uses the sheet's own UI-thread spring as progress, so covers and controls never lag the finger. */
export function usePlayerExpansionStyle(part: PlayerExpansionPart) {
  const reduceMotion = useReducedMotion();
  const source = miniPlayerExpansionRects[part];
  const target = nowPlayingExpansionRects[part];
  return useAnimatedStyle(() => {
    if (reduceMotion || !miniPlayerExpansionActive.get()) return {};
    const height = sheetHeight.get();
    const offset = sheetOffset.get();
    const frame = playerExpansionTransform(
      source.get(),
      target.get(),
      height > 0 ? 1 - offset / height : 1,
      offset,
    );
    if (frame === null) return {};
    return {
      transform: [
        { translateX: frame.translateX },
        { translateY: frame.translateY },
        { scaleX: frame.scaleX },
        { scaleY: frame.scaleY },
      ],
    };
  });
}
