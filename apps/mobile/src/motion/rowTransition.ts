import { MOTION_MS } from "@wave/core";
import { Easing, withTiming, type LayoutAnimationFunction } from "react-native-reanimated";

/**
 * Apply on AnimatedLegendList's itemLayoutAnimation. It owns the absolute positions
 * of recycled cells. A layout on the song inside the cell never sees the row move.
 * Never fly a parked cell in from the edge of the list.
 */
export const rowTransition: LayoutAnimationFunction = (frame) => {
  "worklet";
  const { currentOriginY, targetOriginY, windowHeight } = frame;
  if (
    currentOriginY === targetOriginY ||
    Math.abs(targetOriginY - currentOriginY) >= windowHeight ||
    frame.currentGlobalOriginY >= windowHeight ||
    frame.currentGlobalOriginY + frame.currentHeight <= 0 ||
    frame.targetGlobalOriginY >= windowHeight ||
    frame.targetGlobalOriginY + frame.targetHeight <= 0
  )
    return { initialValues: {}, animations: {} };
  return {
    initialValues: { originY: currentOriginY },
    animations: {
      originY: withTiming(targetOriginY, {
        duration: MOTION_MS.skipIn,
        easing: Easing.out(Easing.exp),
      }),
    },
  };
};
