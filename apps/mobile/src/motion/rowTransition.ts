import { easeOutExpo } from "@/motion/easeOutExpo";
import { layoutDuration, timingConfig } from "@/motion/motionDuration";
import { MOTION_MS } from "@wave/core";
import { withTiming, type LayoutAnimationFunction } from "react-native-reanimated";

/**
 * Apply on AnimatedLegendList's itemLayoutAnimation. It owns the absolute positions
 * of recycled cells. A layout on the song inside the cell never sees the row move.
 * Never fly a parked cell in from the edge of the list.
 */
export const rowTransition: LayoutAnimationFunction = (frame) => {
  "worklet";
  const { currentOriginY, targetOriginY, windowHeight } = frame;
  const duration = layoutDuration(MOTION_MS.skipIn);
  if (
    !duration ||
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
        ...timingConfig(duration),
        easing: easeOutExpo,
      }),
    },
  };
};

/**
 * For cells that share a row's width (the tab bar's): one takes its new width at once and slides
 * from where its middle was, so what it centres moves smoothly.
 */
export const cellTransition: LayoutAnimationFunction = (frame) => {
  "worklet";
  const { targetOriginX } = frame;
  const from = frame.currentOriginX + (frame.currentWidth - frame.targetWidth) / 2;
  const duration = layoutDuration(MOTION_MS.skipIn);
  if (!duration || from === targetOriginX) return { initialValues: {}, animations: {} };
  return {
    initialValues: { originX: from },
    animations: {
      originX: withTiming(targetOriginX, {
        ...timingConfig(duration),
        easing: easeOutExpo,
      }),
    },
  };
};

/** `rowTransition` for a list that scrolls sideways: its tiles close up or make room. */
export const tileTransition: LayoutAnimationFunction = (frame) => {
  "worklet";
  const { currentOriginX, targetOriginX, windowWidth, windowHeight } = frame;
  const duration = layoutDuration(MOTION_MS.skipIn);
  if (
    !duration ||
    currentOriginX === targetOriginX ||
    frame.currentGlobalOriginX >= windowWidth ||
    frame.currentGlobalOriginX + frame.currentWidth <= 0 ||
    frame.targetGlobalOriginX >= windowWidth ||
    frame.targetGlobalOriginX + frame.targetWidth <= 0 ||
    frame.targetGlobalOriginY >= windowHeight ||
    frame.targetGlobalOriginY + frame.targetHeight <= 0
  )
    return { initialValues: {}, animations: {} };
  return {
    initialValues: { originX: currentOriginX },
    animations: {
      originX: withTiming(targetOriginX, {
        ...timingConfig(duration),
        easing: easeOutExpo,
      }),
    },
  };
};
