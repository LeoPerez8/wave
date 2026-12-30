import type { OverlayRect } from "@wave/core";

import { mix } from "@/motion/flightPath";
import { sceneStep } from "@/motion/sceneStep";

/** The card growing from [from] to the first poster at [to], its art giving way to the poster. */
export const recapCardAt = (
  progress: number,
  from: OverlayRect,
  to: OverlayRect,
  radius: number,
) => {
  "worklet";
  const at = sceneStep(progress, 0, 0.8);
  return {
    left: mix(from.left, to.left, at),
    top: mix(from.top, to.top, at),
    width: mix(from.right - from.left, to.right - to.left, at),
    height: mix(from.bottom - from.top, to.bottom - to.top, at),
    borderRadius: mix(radius, 0, at),
    opacity: 1 - recapPosterShownAt(progress),
  };
};

/** How much the card's art, laid out at the card's size, grows to keep covering its box. */
export const recapArtScale = (
  box: { readonly width: number; readonly height: number },
  from: OverlayRect,
): number => {
  "worklet";
  return Math.max(box.width / (from.right - from.left), box.height / (from.bottom - from.top));
};

export const recapPosterShownAt = (progress: number): number => {
  "worklet";
  return sceneStep(progress, 0.35, 0.75);
};
