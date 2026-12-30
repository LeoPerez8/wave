import { MOTION_MS } from "@wave/core";
import { Easing, withTiming, type LayoutAnimationFunction } from "react-native-reanimated";

import { flightAt } from "@/motion/flightPath";
import { layoutDuration, timingConfig } from "@/motion/motionDuration";

/** From a tile's own place to the one that opened it, in dp. */
export interface SimilarStart {
  readonly x: number;
  readonly y: number;
}

/** A circle leaves this much smaller, so the tapped portrait covers all of it. */
const BEHIND = 0.72;

const between = (from: number, to: number, at: number): number => {
  "worklet";
  return Math.max(0, Math.min(1, (at - from) / (to - from)));
};

/**
 * A similar artist [progress] (0 to 1) of the way out, the [order]th to leave: its portrait slides
 * from behind the tapped one, then its name shows. With no [start] measured, both only fade in.
 */
export const similarPicture = (progress: number, order: number, start: SimilarStart | null) => {
  "worklet";
  if (start === null)
    return {
      opacity: between(0, 0.25, progress),
      transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }],
    };
  const at = flightAt(progress, {
    window: [0.1 + 0.075 * order, 0.85 + 0.075 * order],
    ease: "out",
  });
  return {
    opacity: 1,
    transform: [
      { translateX: start.x * (1 - at) },
      { translateY: start.y * (1 - at) },
      { scale: BEHIND + (1 - BEHIND) * at },
    ],
  };
};

export const similarName = (progress: number, order: number, start: SimilarStart | null) => {
  "worklet";
  return {
    opacity:
      start === null
        ? between(0, 0.25, progress)
        : between(0.72 + 0.06 * order, 0.88 + 0.06 * order, progress),
  };
};

/**
 * A grid tile sliding to its new place, in step with the similar artists coming out. One that
 * leaves or enters the screen moves too; one that stays off it, or a grid laid out at another
 * width (or drawn again after the search hid it), is simply there.
 */
export const gridTileTransition: LayoutAnimationFunction = (frame) => {
  "worklet";
  const { currentOriginX, currentOriginY, targetOriginX, targetOriginY, windowHeight } = frame;
  const duration = layoutDuration(MOTION_MS.similarOut) * 0.75;
  const above =
    frame.currentGlobalOriginY + frame.currentHeight <= 0 &&
    frame.targetGlobalOriginY + frame.targetHeight <= 0;
  const below =
    frame.currentGlobalOriginY >= windowHeight && frame.targetGlobalOriginY >= windowHeight;
  if (
    !duration ||
    above ||
    below ||
    frame.currentWidth !== frame.targetWidth ||
    (currentOriginX === targetOriginX && currentOriginY === targetOriginY)
  )
    return { initialValues: {}, animations: {} };
  const timing = { ...timingConfig(duration), easing: Easing.inOut(Easing.cubic) };
  return {
    initialValues: { originX: currentOriginX, originY: currentOriginY },
    animations: {
      originX: withTiming(targetOriginX, timing),
      originY: withTiming(targetOriginY, timing),
    },
  };
};
