/**
 * The Lyrics view's size (docs/spec.md, "Lyrics size"): a pinch makes the
 * lyrics bigger or smaller, 70% to 200% of their normal size, which already
 * follows Android's font size. The Lyrics view runs these on the UI thread,
 * inside Reanimated worklets, so the lyrics follow the fingers while
 * JavaScript is busy: those functions start with the "worklet" directive.
 */

export const LYRICS_SCALE = { min: 0.7, max: 2, normal: 1 } as const;

/** A scale on the range; anything that isn't a number is the normal size. */
const clamp = (scale: number): number => {
  "worklet";
  if (!Number.isFinite(scale)) return LYRICS_SCALE.normal;
  return Math.min(LYRICS_SCALE.max, Math.max(LYRICS_SCALE.min, scale));
};

/**
 * Where a pinch that wants [raw] takes lyrics at [previous]: [raw] kept to
 * the range, and whether a light haptic marks the step: on reaching 70% or
 * 200%, and on passing 100% either way (how one finds the normal size again).
 */
export const lyricsScale = (
  previous: number,
  raw: number,
): { readonly scale: number; readonly haptic: boolean } => {
  "worklet";
  const scale = clamp(raw);
  const reachedLimit =
    (scale === LYRICS_SCALE.min && previous > LYRICS_SCALE.min) ||
    (scale === LYRICS_SCALE.max && previous < LYRICS_SCALE.max);
  const normal = LYRICS_SCALE.normal;
  const passedNormal =
    (previous < normal && scale >= normal) || (previous > normal && scale <= normal);
  return { scale, haptic: reachedLimit || passedNormal };
};

/**
 * What the pill shows while a pinch is held: the scale as a percentage of
 * the normal size, to the nearest 5% so the label doesn't flicker as the
 * fingers move (the lyrics themselves keep following them smoothly).
 */
export const lyricsScalePercent = (scale: number): number => {
  "worklet";
  return Math.round((clamp(scale) * 100) / 5) * 5;
};

const NUMBER = /^-?\d+(\.\d+)?$/;

/** The size from what's stored: the normal size when nothing (or nothing readable) is. */
export const readLyricsScale = (stored: string | null): number => {
  const text = stored?.trim() ?? "";
  return NUMBER.test(text) ? clamp(Number(text)) : LYRICS_SCALE.normal;
};

/** What to store for [scale], to the thousandth: nothing at the normal size, so it syncs as unset. */
export const storedLyricsScale = (scale: number): string | null => {
  const kept = Math.round(clamp(scale) * 1000) / 1000;
  return kept === LYRICS_SCALE.normal ? null : String(kept);
};

/**
 * What a pinch holds still: where the lyrics were scrolled to ([offset]) as
 * it started, the held point's place in the lyrics then ([at]), and where
 * the lines start ([linesAt]), as what's above them doesn't grow.
 */
export interface LyricsPinchHold {
  readonly offset: number;
  readonly at: number;
  readonly linesAt: number;
}

/**
 * Where to scroll the lyrics mid-pinch so the held point stays put on
 * screen: it sits at [at] now, laid out at [laidScale], and the pinch is at
 * [scale]. Lines rewrap as they grow, so their height isn't in proportion to
 * the scale (#1659): the point's place comes from its layout, and the scale
 * only guesses the rest while the layout lags the fingers.
 */
export const lyricsPinchScroll = (
  hold: LyricsPinchHold,
  now: { readonly at: number; readonly laidScale: number; readonly scale: number },
): number => {
  "worklet";
  const at =
    now.at <= hold.linesAt
      ? now.at
      : hold.linesAt + ((now.at - hold.linesAt) * now.scale) / now.laidScale;
  return Math.max(0, hold.offset + at - hold.at);
};
