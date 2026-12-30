import type { OverlayRect } from "@wave/core";
import type { Measurable } from "./measureRect";

export interface ArtworkOpening {
  readonly key: string;
  readonly uri: string;
  readonly frame: OverlayRect;
  readonly capturedAt: number;
  readonly node?: Measurable;
  readonly isCurrent?: () => boolean;
}

let opening: ArtworkOpening | undefined;
let returnTarget: ArtworkOpening | undefined;

/** Save the pressed artwork's measured window frame for the destination's first layout. */
export const rememberArtworkOpening = (next: ArtworkOpening): void => {
  opening = next;
  returnTarget = next;
};

/** Consume only a recent, matching opening with positive geometry. */
export const takeArtworkOpening = (
  key: string,
  uri: string | undefined,
  destination: OverlayRect | undefined,
  now = Date.now(),
): ArtworkOpening | undefined => {
  const candidate = opening;
  if (
    candidate === undefined ||
    candidate.key !== key ||
    uri === undefined ||
    candidate.uri !== uri ||
    destination === undefined ||
    destination.right <= destination.left ||
    destination.bottom <= destination.top ||
    now - candidate.capturedAt < 0 ||
    now - candidate.capturedAt > 1200 ||
    candidate.frame.right <= candidate.frame.left ||
    candidate.frame.bottom <= candidate.frame.top
  )
    return undefined;
  opening = undefined;
  returnTarget = candidate;
  return candidate;
};

/** Keep the original cell as a return target while its detail page is on the stack. */
export const artworkReturnTarget = (
  key: string,
  uri: string | undefined,
): ArtworkOpening | undefined => {
  const candidate = returnTarget;
  if (
    candidate === undefined ||
    candidate.key !== key ||
    uri === undefined ||
    candidate.uri !== uri ||
    candidate.node === undefined ||
    candidate.isCurrent?.() === false
  )
    return undefined;
  return candidate;
};

export const clearArtworkReturnTarget = (key: string): void => {
  if (opening?.key === key) opening = undefined;
  if (returnTarget?.key === key) returnTarget = undefined;
};

/** A source may receive a return animation only while its full cell is on screen. */
export const artworkFrameIsVisible = (
  frame: OverlayRect | undefined,
  width: number,
  height: number,
): boolean =>
  frame !== undefined &&
  frame.left >= 0 &&
  frame.top >= 0 &&
  frame.right <= width &&
  frame.bottom <= height;

/** Geometry for a real transform from [source] into [destination]. */
export const artworkTransform = (source: OverlayRect, destination: OverlayRect) => ({
  translateX: (source.left + source.right - destination.left - destination.right) / 2,
  translateY: (source.top + source.bottom - destination.top - destination.bottom) / 2,
  scaleX: (source.right - source.left) / (destination.right - destination.left),
  scaleY: (source.bottom - source.top) / (destination.bottom - destination.top),
});
