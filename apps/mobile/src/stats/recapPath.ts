import { RADIUS, type OverlayRect } from "@wave/core";

import { mix } from "@/motion/flightPath";
import { sceneStep } from "@/motion/sceneStep";

/** The share of the flight from which the poster shows under the card that dissolves into it. */
export const RECAP_LANDS_AT = 0.7;
/** The card covers it a little before: on the way back the page fades before the card uncovers it. */
const COVERS_AT = 0.6;

/** The card growing from [from] to cover the first poster at [to]. */
export const recapCardAt = (
  progress: number,
  from: OverlayRect,
  to: OverlayRect,
  radius: number,
) => {
  "worklet";
  const at = sceneStep(progress, 0, COVERS_AT);
  return {
    left: mix(from.left, to.left, at),
    top: mix(from.top, to.top, at),
    width: mix(from.right - from.left, to.right - to.left, at),
    height: mix(from.bottom - from.top, to.bottom - to.top, at),
    borderRadius: mix(radius, 0, at),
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

/** Where a poster has a cover: its middle in the window, its side, tilt and whether it's a circle. */
export interface CoverPlace {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly angle: number;
  readonly round: boolean;
}

/** A cover on its way from its place on the poster to the middle of a window [width] by [height]. */
export const coverGrowthAt = (
  progress: number,
  from: CoverPlace | undefined,
  width: number,
  height: number,
) => {
  "worklet";
  if (from === undefined)
    return { opacity: progress, radius: RADIUS.none, x: 0, y: 0, angle: 0, scale: 1 };
  const size = Math.min(width, height);
  return {
    // The poster draws the same cover under it: only a crop that differs shows in this fade.
    opacity: sceneStep(progress, 0, 0.12),
    radius: from.round ? mix(size / 2, 0, progress) : 0,
    x: mix(from.x - width / 2, 0, progress),
    y: mix(from.y - height / 2, 0, progress),
    angle: mix(from.angle, 0, progress),
    scale: mix(from.size / size, 1, progress),
  };
};
