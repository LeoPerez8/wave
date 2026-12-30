import type { OverlayRect } from "@wave/core";

import { flightAt } from "@/motion/flightPath";
import { stretch } from "@/nowPlaying/playerMorphGeometry";

/** The part of the flight the cover and its lines take to the card; the rest arrives round them. */
export const CARRY_WINDOW: readonly [number, number] = [0, 0.8];

/** How far inside the cover the Story starts, so it comes out from behind it. */
const INSET = 18;
/** How far under its place a destination starts, in dp. */
const RISE = 36;
/** The destinations that leave one after another; a row has no more in sight. */
const STAGGERED = 3;

/** How a Story laid out at [story] is moved and sized to stand behind [cover]. */
export interface GroundStart {
  readonly x: number;
  readonly y: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

export const groundStart = (cover: OverlayRect, story: OverlayRect): GroundStart => ({
  x: (cover.left + cover.right - story.left - story.right) / 2,
  y: (cover.top + cover.bottom - story.top - story.bottom) / 2,
  scaleX: (cover.right - cover.left - INSET * 2) / (story.right - story.left),
  scaleY: (cover.bottom - cover.top - INSET * 2) / (story.bottom - story.top),
});

/** The Story's ground at [progress]: it grows from behind the cover, or fades in where it stands. */
export const groundAt = (progress: number, start: GroundStart | null) => {
  "worklet";
  const left = start === null ? 0 : 1 - flightAt(progress, { window: [0, 0.8], ease: "inOut" });
  return {
    opacity: stretch(progress, 0.05, 0.3),
    x: left * (start?.x ?? 0),
    y: left * (start?.y ?? 0),
    scaleX: 1 + left * ((start?.scaleX ?? 1) - 1),
    scaleY: 1 + left * ((start?.scaleY ?? 1) - 1),
  };
};

/** The destination [index] of the row at [progress]: each rises a little after the one before. */
export const destinationAt = (progress: number, index: number) => {
  "worklet";
  const start = 0.4 + 0.07 * Math.min(index, STAGGERED);
  const at = 1 - (1 - stretch(progress, start, start + 0.39)) ** 3;
  return { opacity: at, y: RISE * (1 - at) };
};
