import type { OverlayRect } from "@wave/core";

import { flightAt } from "../motion/flightPath.ts";

/**
 * Recognize growing from its button (#3339): the button's five bars spread along the field, move
 * as they listen, and go down to the card's wave. All of it follows one progress, 0 at the button
 * and 1 in the card, so the way back is the same path.
 */
export const BARS = 24;
/** A bar's own size in dp, which its frames scale down. */
export const BAR = { width: 2, height: 30 } as const;
/** The room between the field's edges and its first and last bars, in dp. */
const INSET = 20;

/** The button's glyph (`RecognizeIcon`), on its 24dp grid: the first bar, their gap and heights. */
const GLYPH = { grid: 24, first: 4, gap: 4, heights: [4, 12, 18, 10, 4] } as const;

const STRETCH = [0.02, 0.32] as const;
const DESCENT = [0.5, 0.86] as const;
/** The part of the way the card forms in, and the pill it takes over from fades. */
export const CARD_FORMS = [0.6, 0.92] as const;
/** The card's own wave takes over from the bars. */
export const WAVE_TAKES_OVER = [0.88, 1] as const;

export interface GrowthPlaces {
  /** The button's glyph. */
  readonly glyph: OverlayRect;
  readonly field: OverlayRect;
  /** The card's wave. */
  readonly wave: OverlayRect;
}

const mix = (from: number, to: number, at: number): number => {
  "worklet";
  return from + (to - from) * at;
};
const share = (progress: number, [start, end]: readonly [number, number]): number => {
  "worklet";
  return Math.max(0, Math.min(1, (progress - start) / (end - start)));
};
const eased = (progress: number, window: readonly [number, number]): number => {
  "worklet";
  return flightAt(progress, { window, ease: "inOut" });
};
const middle = ({ top, bottom }: OverlayRect): number => {
  "worklet";
  return (top + bottom) / 2;
};

/** How loud bar [n] looks [ms] into listening, from 0 to 1. */
const loudness = (n: number, ms: number): number => {
  "worklet";
  return 0.18 + 0.82 * Math.abs(Math.sin(ms / 190 + n * 0.9) * Math.sin(ms / 330 + n * 0.37));
};

/** Bar [n] at [progress]: its centre in the window, its height and how much of it shows. */
export const barAt = (n: number, progress: number, places: GrowthPlaces, ms: number) => {
  "worklet";
  const { glyph, field, wave } = places;
  const unit = (glyph.right - glyph.left) / GLYPH.grid;
  // The last five are the glyph's own; the others come out from behind its first.
  const own = n - (BARS - GLYPH.heights.length);
  const along = n / (BARS - 1);
  const spread = eased(progress, STRETCH);
  const down = eased(progress, DESCENT);
  const inGlyph = glyph.left + unit * (GLYPH.first + GLYPH.gap * Math.max(0, own));
  const inField = mix(field.left + INSET, field.right - INSET, along);
  const inWave = mix(wave.left, wave.right, along);
  const room = mix(BAR.height, wave.bottom - wave.top, down);
  const appears = own >= 0 ? 1 : Math.max(0, Math.min(1, spread * 2 - 1 + along));
  return {
    x: mix(mix(inGlyph, inField, spread), inWave, down),
    y: mix(mix(middle(glyph), middle(field), spread), middle(wave), down),
    height: mix(unit * (GLYPH.heights[own] ?? 0), loudness(n, ms) * room, spread),
    opacity: appears * (1 - share(progress, WAVE_TAKES_OVER)),
  };
};

/** The pill the bars listen in at [progress]: the button's size, then the field's, then the card's. */
export const pillAt = (progress: number, { glyph, field, wave }: GrowthPlaces) => {
  "worklet";
  const spread = eased(progress, STRETCH);
  const height = field.bottom - field.top;
  const start = (glyph.left + glyph.right - height) / 2;
  const right = mix(start + height, field.right, spread);
  const left = mix(start, field.left, spread);
  return {
    left,
    top: mix(field.top, middle(wave) - height / 2, eased(progress, DESCENT)),
    width: right - left,
    height,
    opacity: Math.min(1, spread * 3) * (1 - share(progress, CARD_FORMS)),
  };
};
