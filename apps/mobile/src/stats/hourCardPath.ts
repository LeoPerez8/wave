import { RADIUS, type OverlayRect } from "@wave/core";

import { grid } from "@/catalog/grid";
import { mix } from "@/motion/flightPath";
import { sceneStep } from "@/motion/sceneStep";

/** The square's corner as it leaves. */
const SQUARE_RADIUS = 3;
/** A cover's size as it comes out, as a share of its own. */
const COVER_FROM = 0.25;

/** When the songs begin to come out, as a share of the card's opening. */
export const SONGS_FROM = 0.36;

/** The square on its way to a card [width] by [height] at the origin, and how much of a card it is. */
export const hourCardAt = (
  progress: number,
  square: OverlayRect,
  width: number,
  height: number,
) => {
  "worklet";
  const at = sceneStep(progress, 0.02, 0.62);
  return {
    left: mix(square.left, 0, at),
    top: mix(square.top, 0, sceneStep(progress, 0.02, 0.5)),
    width: mix(square.right - square.left, width, at),
    height: mix(square.bottom - square.top, height, at),
    borderRadius: mix(SQUARE_RADIUS, RADIUS.recap, at),
    card: sceneStep(progress, 0.08, 0.5),
  };
};

/** How much of the card's room under the map is open: it is whole before the card is. */
export const hourRoomAt = (progress: number): number => {
  "worklet";
  return sceneStep(progress, 0, 0.6);
};

/** The cover of row [index] on its way out of the middle of the card to its place at [left], [top]. */
export const hourCoverAt = (
  filled: number,
  index: number,
  middle: { readonly x: number; readonly y: number },
  left: number,
  top: number,
) => {
  "worklet";
  const start = 0.055 * index;
  const at = sceneStep(filled, start, 0.47 + 0.0625 * index);
  const half = grid.rowCover / 2;
  return {
    opacity: sceneStep(filled, start, start + 0.12),
    transform: [
      { translateX: mix(middle.x - half, left, at) },
      { translateY: mix(middle.y - half, top, at) },
      { scale: mix(COVER_FROM, 1, at) },
    ],
  };
};

/** How much of row [index] shows under its cover: none until that has landed. */
export const hourRowAt = (filled: number, index: number): number => {
  "worklet";
  const start = 0.47 + 0.0625 * index;
  return sceneStep(filled, start, start + 0.28);
};

/**
 * How far the page scrolls for a card ending at [bottom] to be whole over [floor], where the chrome
 * begins: never so far that [row], the top of its square, goes over [ceiling].
 */
export const hourCardScroll = (
  { bottom, row }: { readonly bottom: number; readonly row: number },
  { ceiling, floor }: { readonly ceiling: number; readonly floor: number },
): number => Math.max(0, Math.min(bottom - floor, row - ceiling));
