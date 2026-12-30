import type { OverlayRect } from "@wave/core";

export interface ArtworkOpening {
  readonly key: string;
  readonly uri: string;
  readonly frame: OverlayRect;
  readonly capturedAt: number;
}

let opening: ArtworkOpening | undefined;

/** Save the pressed artwork's measured window frame for the destination's first layout. */
export const rememberArtworkOpening = (next: ArtworkOpening): void => {
  opening = next;
};

/** Consume only a recent, matching opening with positive geometry. */
export const takeArtworkOpening = (
  key: string,
  uri: string | undefined,
  now = Date.now(),
): ArtworkOpening | undefined => {
  const candidate = opening;
  opening = undefined;
  if (
    candidate === undefined ||
    candidate.key !== key ||
    uri === undefined ||
    candidate.uri !== uri ||
    now - candidate.capturedAt < 0 ||
    now - candidate.capturedAt > 1200 ||
    candidate.frame.right <= candidate.frame.left ||
    candidate.frame.bottom <= candidate.frame.top
  )
    return undefined;
  return candidate;
};

/** Geometry for a real transform from [source] into [destination]. */
export const artworkTransform = (source: OverlayRect, destination: OverlayRect) => ({
  translateX: source.left - destination.left,
  translateY: source.top - destination.top,
  scaleX: (source.right - source.left) / (destination.right - destination.left),
  scaleY: (source.bottom - source.top) / (destination.bottom - destination.top),
});
