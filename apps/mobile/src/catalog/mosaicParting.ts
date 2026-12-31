/** The playlist's cover grows in this part of its flight, once its name has begun to make way. */
export const COVER_GROWS = [0.12, 0.9] as const;

/** The gap between two covers at the widest, and the corners they take there, in dp on screen. */
const GAP = 10;
const CORNER = 6;

/**
 * Where cover [place] of the four stands, in reading order, with the flight at [progress]: the four
 * draw back into their own corners of the mosaic, which grows from [from] to [size], and join
 * again. In units of the mosaic laid out at [size].
 */
export const partedCover = (progress: number, place: number, from: number, size: number) => {
  "worklet";
  const [start, end] = COVER_GROWS;
  const t = Math.max(0, Math.min(1, (progress - start) / (end - start)));
  const apart = Math.sin(Math.PI * t);
  // How many of its own units one dp on screen is by now. The box grows by the flight's own ease.
  const eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
  const unit = size / (from + (size - from) * eased);
  const half = size / 2;
  // Never more than a small part of a cover, while the mosaic is still a row's.
  const back = Math.min((GAP / 2) * apart * unit, half / 5);
  return {
    left: place % 2 === 0 ? 0 : half + back,
    top: place < 2 ? 0 : half + back,
    side: half - back,
    corner: Math.min(CORNER * apart * unit, half / 5),
  };
};
