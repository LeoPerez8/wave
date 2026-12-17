/**
 * A Recap's colours follow the theme (#2361). Its posters, Stats' Recap tiles
 * and Home's Recap card sit on grainy iridescent fields (`recap-*.jpg` in the
 * app), each drawn once with its hue turned to the theme's: the summary and
 * album fields to the primary (accent), the artist field to the secondary
 * (highlight). The ink is a pastel of that hue.
 */

import { hexToHsv, hsvToHex, toOklch } from "./colour.ts";
import { DEFAULT_THEME } from "./theme.ts";

/** The three poster fields, in the posters' order. */
export type RecapField = "summary" | "artist" | "album";

const POSTER_FIELDS: readonly RecapField[] = ["summary", "artist", "album"];

/** Each field image's own dominant hue, in degrees, as drawn in its JPG. */
export const RECAP_FIELD_HUES: Readonly<Record<RecapField, number>> = {
  summary: 352,
  artist: 268,
  album: 194,
};

/** The fields' dark reading area, under the iridescent band, where the ink sits. */
export const RECAP_FIELD_GROUND = "#181619";

/** A field turned to a theme hue, with the ink that goes on it. */
export interface RecapTint {
  readonly field: RecapField;
  /** The theme hue the field takes, in degrees. */
  readonly hue: number;
  /** The whole degrees to turn the field's hue by, -179 to 180. */
  readonly rotation: number;
  /** A pastel of `hue`, for text and the Wave mark. */
  readonly ink: string;
}

/** The theme's primary and secondary as they draw: the accent and highlight tokens. */
export interface RecapThemeInks {
  readonly accent: string;
  readonly highlight: string;
}

/** Below this OKLCH chroma an ink reads as white or grey: it has no hue to give. */
const GREY = 0.03;

const hueOf = (colour: string, fallback: string): number =>
  hexToHsv(toOklch(colour).c < GREY ? fallback : colour).h;

/** The pastel ink of a hue: light enough to read on the fields' dark ground. */
const pastel = (hue: number): string => hsvToHex({ h: hue, s: 0.36, v: 1 });

/**
 * A field's colours under the theme: summary and album take the accent, the
 * artist field the highlight. A white or grey ink (the default theme) falls
 * back to Wave's teal or ember.
 */
export const recapTint = (field: RecapField, theme: RecapThemeInks): RecapTint => {
  const hue =
    field === "artist"
      ? hueOf(theme.highlight, DEFAULT_THEME.dark.highlight)
      : hueOf(theme.accent, DEFAULT_THEME.dark.accent);
  const rotation = Math.round(((((hue - RECAP_FIELD_HUES[field]) % 360) + 540) % 360) - 180);
  return { field, hue, rotation: rotation === -180 ? 180 : rotation, ink: pastel(hue) };
};

/** The field of the poster at `index` (summary, artist, album). */
export const recapPosterField = (index: number): RecapField =>
  POSTER_FIELDS[index] ?? POSTER_FIELDS[0]!;

/** The field a Recap's tile and Home card show: a month's summary, a year's artist field. */
export const recapEntryField = (kind: "month" | "year"): RecapField =>
  kind === "year" ? "artist" : "summary";

/**
 * A hue rotation as a 4×5 colour matrix, row-major (Skia's `ColorFilter.MakeMatrix`,
 * the same as SVG's `feColorMatrix type="hueRotate"`). Greys stay grey.
 */
export const hueRotateMatrix = (degrees: number): number[] => {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    0.213 + c * 0.787 - s * 0.213,
    0.715 - c * 0.715 - s * 0.715,
    0.072 - c * 0.072 + s * 0.928,
    0,
    0,
    0.213 - c * 0.213 + s * 0.143,
    0.715 + c * 0.285 + s * 0.14,
    0.072 - c * 0.072 - s * 0.283,
    0,
    0,
    0.213 - c * 0.213 - s * 0.787,
    0.715 - c * 0.715 + s * 0.715,
    0.072 + c * 0.928 + s * 0.072,
    0,
    0,
    0,
    0,
    0,
    1,
    0,
  ];
};
