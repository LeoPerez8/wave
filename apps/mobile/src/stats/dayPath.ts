import type { OverlayRect } from "@wave/core";

import { mix } from "@/motion/flightPath";
import { sceneStep } from "@/motion/sceneStep";

/** The square's corner as it leaves, and the corner it has while it is a card half way. */
const SQUARE_RADIUS = 2;
const CARD_RADIUS = 30;

/** The tapped day filling a window [width] by [height], whole before its light goes. */
export const dayAt = (progress: number, from: OverlayRect, width: number, height: number) => {
  "worklet";
  const at = sceneStep(progress, 0, 0.55);
  const card = Math.sin(Math.PI * at) * CARD_RADIUS;
  return {
    left: mix(from.left, 0, at),
    top: mix(from.top, 0, at),
    width: mix(from.right - from.left, width, at),
    height: mix(from.bottom - from.top, height, at),
    borderRadius: mix(SQUARE_RADIUS, 0, at) + card,
    opacity: 1 - sceneStep(progress, 0.55, 0.85),
  };
};

/** How much of Listening History shows: none until the day covers the window. */
export const historyShownAt = (progress: number): number => {
  "worklet";
  return sceneStep(progress, 0.55, 1);
};
