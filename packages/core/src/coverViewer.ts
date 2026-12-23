/**
 * An album's cover seen large (docs/spec.md, story 15a): what the fingers do to it. Pinched, it
 * grows with the crop screen's math (`imageFraming`), the cover as a photo framed by the square
 * it fills at rest. Zoomed in, a drag moves it; at rest, a drag down takes it away.
 *
 * What runs on the UI thread starts with the "worklet" directive (see `imageFraming`).
 */
import {
  CENTRE_FRAMING,
  panFraming,
  pinchFraming,
  type ImageFraming,
  type ImageSize,
} from "./imageFraming.ts";
import { sheetSwipeCloses } from "./overlay.ts";

/** A cover's shape for the framing math: square, whatever its pixels. */
export const COVER_SHAPE: ImageSize = { width: 1, height: 1 };

/** Where the fingers have the cover. */
export interface CoverTouch {
  readonly framing: ImageFraming;
  /** How far down a drag has taken it, in dp; 0 while zoomed in. */
  readonly drop: number;
  /** Two fingers have pinched since the touch began: what's left of it doesn't close the cover. */
  readonly pinched: boolean;
}

/** The whole cover at the screen's width, untouched. */
export const COVER_AT_REST: CoverTouch = { framing: CENTRE_FRAMING, drop: 0, pinched: false };

/** [touch] after a finger moves [dx], [dy] dp over a cover [side] dp wide at rest. */
export const dragCover = (side: number, touch: CoverTouch, dx: number, dy: number): CoverTouch => {
  "worklet";
  if (touch.pinched || touch.framing.zoom > 1)
    return { ...touch, framing: panFraming(COVER_SHAPE, side, touch.framing, dx, dy), drop: 0 };
  return { ...touch, drop: Math.max(0, touch.drop + dy) };
};

/** [touch] after a pinch grows the cover by [factor] around [focalX], [focalY] dp from its corner at rest. */
export const pinchCover = (
  side: number,
  touch: CoverTouch,
  factor: number,
  focalX: number,
  focalY: number,
): CoverTouch => {
  "worklet";
  return {
    framing: pinchFraming(COVER_SHAPE, side, touch.framing, factor, focalX, focalY),
    drop: 0,
    pinched: true,
  };
};

/** Whether the cover, let go at [velocityY] dp/s, closes; otherwise it settles back. A sheet's rule. */
export const coverDropCloses = (side: number, touch: CoverTouch, velocityY: number): boolean =>
  touch.drop > 0 && sheetSwipeCloses({ translationY: touch.drop, velocityY, height: side });
