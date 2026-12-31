import { easeOutExpo } from "@/motion/easeOutExpo";
import { layoutDuration, timingConfig } from "@/motion/motionDuration";
import { MOTION_MS } from "@wave/core";
import { withTiming, type LayoutAnimationFunction } from "react-native-reanimated";

/** Move and resize a mounted cell only when both geometries are on screen. */
export const visibleCellTransition: LayoutAnimationFunction = (frame) => {
  "worklet";
  const duration = layoutDuration(MOTION_MS.skipIn);
  const { currentOriginX, currentOriginY, targetOriginX, targetOriginY } = frame;
  if (
    !duration ||
    (currentOriginX === targetOriginX &&
      currentOriginY === targetOriginY &&
      frame.currentWidth === frame.targetWidth &&
      frame.currentHeight === frame.targetHeight) ||
    frame.currentGlobalOriginY >= frame.windowHeight ||
    frame.currentGlobalOriginY + frame.currentHeight <= 0 ||
    frame.targetGlobalOriginY >= frame.windowHeight ||
    frame.targetGlobalOriginY + frame.targetHeight <= 0
  )
    return { initialValues: {}, animations: {} };
  const timing = { ...timingConfig(duration), easing: easeOutExpo };
  return {
    initialValues: {
      originX: currentOriginX,
      originY: currentOriginY,
      width: frame.currentWidth,
      height: frame.currentHeight,
    },
    animations: {
      originX: withTiming(targetOriginX, timing),
      originY: withTiming(targetOriginY, timing),
      width: withTiming(frame.targetWidth, timing),
      height: withTiming(frame.targetHeight, timing),
    },
  };
};
