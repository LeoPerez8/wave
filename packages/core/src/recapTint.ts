/**
 * A Recap's colours follow the theme (#2361). Its posters, Stats' Recap tiles
 * and Home's Recap card sit on grainy iridescent fields (`recap-*.jpg` in the
 * app), each drawn once with its hue turned to the theme's: the summary and
 * album fields to the primary (accent), the artist field to the secondary
 * (highlight). The ink is a pastel of that hue.
 */

import { hexToHsv, hsvToHex, rgbToHsv, toOklch } from "./colour.ts";
import { DEFAULT_THEME } from "./theme.ts";

/** Three fields shared by the six posters. */
export type RecapField = "summary" | "artist" | "album";

const POSTER_FIELDS: readonly RecapField[] = [
  "summary",
  "artist",
  "artist",
  "summary",
  "summary",
  "album",
];

/** Each field image's band colour: the mean of its saturated pixels, as drawn in its JPG. */
export const RECAP_FIELD_COLOURS: Readonly<Record<RecapField, string>> = {
  summary: "#b96b71",
  artist: "#9376a4",
  album: "#598299",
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
  return { field, hue, rotation: turnTo(RECAP_FIELD_COLOURS[field], hue), ink: pastel(hue) };
};

const hueGap = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);

type Rgb = readonly [number, number, number];

/** A `#rrggbb` colour's channels, 0 to 1. */
const channels = (colour: string): Rgb =>
  [1, 3, 5].map((i) => Number.parseInt(colour.slice(i, i + 2), 16) / 255) as unknown as Rgb;

/** [rgb] through one row of a colour matrix, clamped to sRGB and rounded to its 255 steps. */
const through = ([r, g, b]: Rgb, matrix: readonly number[], row: number): number =>
  Math.round(
    Math.min(1, Math.max(0, matrix[row]! * r + matrix[row + 1]! * g + matrix[row + 2]! * b)) * 255,
  );

/** `colour` through a colour matrix (`hueRotateMatrix`'s layout), clamped to sRGB. */
export const applyColourMatrix = (colour: string, matrix: readonly number[]): string => {
  const rgb = channels(colour);
  return `#${[0, 5, 10]
    .map((row) => through(rgb, matrix, row).toString(16).padStart(2, "0"))
    .join("")}`;
};

/** The turns tried: every whole degree from -179 to 180. */
const FIRST_TURN = -179;
const TURNS = 360;

/** The hue each turn gives a field's band colour: always the same, so worked out once a field. */
const turnedHues = new Map<string, readonly number[]>();

const huesTurned = (colour: string): readonly number[] => {
  const known = turnedHues.get(colour);
  if (known !== undefined) return known;
  const rgb = channels(colour);
  const hues = Array.from({ length: TURNS }, (_, index) => {
    const matrix = hueRotateMatrix(FIRST_TURN + index);
    return rgbToHsv([
      through(rgb, matrix, 0) / 255,
      through(rgb, matrix, 5) / 255,
      through(rgb, matrix, 10) / 255,
    ]).h;
  });
  turnedHues.set(colour, hues);
  return hues;
};

/**
 * The whole degrees (-179 to 180) that turn `colour` to `hue`. The matrix keeps
 * luminance, so its turn isn't the hue difference: the turn is the one that
 * lands the field's band colour nearest `hue`.
 */
const turnTo = (colour: string, hue: number): number => {
  let best = 0;
  let bestGap = Number.POSITIVE_INFINITY;
  huesTurned(colour).forEach((turned, index) => {
    const gap = hueGap(turned, hue);
    if (gap < bestGap) {
      best = FIRST_TURN + index;
      bestGap = gap;
    }
  });
  return best;
};

/** The field of the poster at `index` (summary, artist, song, habits, age, album). */
export const recapPosterField = (index: number): RecapField =>
  POSTER_FIELDS[index] ?? POSTER_FIELDS[0]!;

/** The original poster palette on Wave's colours and on themes without a hue.
 * The song and age have their own solid papers in every theme. */
export function recapPosterTint(index: number, theme: RecapThemeInks): RecapTint {
  const field = recapPosterField(index);
  const token = field === "artist" ? "highlight" : "accent";
  const colour = theme[token];
  if (
    index !== 2 &&
    index !== 4 &&
    colour !== DEFAULT_THEME.dark[token] &&
    colour !== DEFAULT_THEME.light[token] &&
    toOklch(colour).c >= GREY
  ) {
    return recapTint(field, theme);
  }
  const ink =
    index === 2 ? "#ffad85" : index === 4 ? "#dfc8ff" : field === "artist" ? "#ffce98" : "#9bffec";
  return { field, ink, hue: hexToHsv(ink).h, rotation: 0 };
}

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
