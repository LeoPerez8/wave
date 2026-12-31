import {
  backgroundPickerColour,
  darkBackgroundColourAllowed,
  hexToHsv,
  hsvToHex,
  lightBackgroundColourAllowed,
  parseColourText,
  parseHexColour,
  type BackgroundGroup,
  type ColourPickerRange,
  type Hsv,
  type InkGroup,
} from "@wave/core";

const isBackground = (group: InkGroup): group is BackgroundGroup =>
  group === "light" || group === "dark";

/** Whether a background row takes `hex` (`#rrggbb`); Primary and Secondary take any colour. */
const allowed = (group: InkGroup, hex: string): boolean =>
  group === "light"
    ? lightBackgroundColourAllowed(hex)
    : group === "dark"
      ? darkBackgroundColourAllowed(hex)
      : true;

/**
 * The colour the Theme picker gives for a point `hsv`, `#rrggbb`. A background
 * row's colour is held to that row's range (Core's `backgroundPickerColour`),
 * so the field, the preview and Done always get a colour the row accepts.
 */
export const pickerColour = (group: InkGroup, hsv: Hsv): string =>
  isBackground(group) ? backgroundPickerColour(group, hsv) : hsvToHex(hsv);

/**
 * The colour the picker opens on for `initial`: a background row's colour
 * outside its range (Default's black, say) moves to the nearest one it takes.
 */
export const pickerStart = (group: InkGroup, initial: string): string => {
  const hex = parseHexColour(initial);
  if (hex !== null && allowed(group, hex)) return hex;
  return isBackground(group) ? backgroundPickerColour(group, hexToHsv(hex ?? "#000000")) : initial;
};

/** Why the hex typed isn't picked: not a hex colour, or not one the background row takes. */
export type TypedColourError = "format" | "range";

/**
 * What the hex field's `text` picks (Core's `parseColourText`): the colour (`#rrggbb`), or null
 * with why not, `format` for text that isn't a colour and `range` for one the
 * background row doesn't take.
 */
export const typedColour = (
  group: InkGroup,
  text: string,
): { hex: string; error: null } | { hex: null; error: TypedColourError } => {
  const hex = parseColourText(text);
  if (hex === null) return { hex: null, error: "format" };
  if (!allowed(group, hex)) return { hex: null, error: "range" };
  return { hex, error: null };
};

/**
 * The colour Paste picks from the clipboard's `text` (Core's `parseColourText`), or null when it
 * holds none. A background row's colour outside its range moves to the nearest one it takes, as
 * the picker does when it opens on one (#2035).
 */
export const pastedColour = (group: InkGroup, text: string): string | null => {
  const hex = parseColourText(text);
  return hex === null ? null : pickerStart(group, hex);
};

/** The hue [to] as the turn nearest to [from], in degrees, so the marker goes the short way round. */
export const nearestTurn = (from: number, to: number): number =>
  to + 360 * Math.round((from - to) / 360);

/**
 * The colour at the bottom of the black ramp laid over the shade square,
 * `#000000aa`. The square's base is drawn at the range's most brightness, so
 * black at 1 − least ÷ most leaves the least brightness `pickColour` gives
 * at the bottom.
 */
export const shadeOverlayEnd = (range: ColourPickerRange | undefined): string => {
  const alpha = range === undefined ? 1 : 1 - range.minValue / range.maxValue;
  return `#000000${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0")}`;
};
