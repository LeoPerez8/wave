/** The shared inks of the launcher icon and native splash. */
import { toOklch } from "./colour.ts";
import {
  CUSTOM_INK,
  DEFAULT_THEME_CHOICE,
  FORMER_INK_SWATCHES,
  THEME_SWATCHES,
  WHITE_INK,
  chooseCustomInk,
  inkDistance,
  themeFor,
  type InkGroup,
  type InkSwatch,
  type ThemeChoice,
} from "./themeChoice.ts";

export interface PaletteInk {
  /** Stable Android resource/alias name component, e.g. `teal` or `vivid209`. */
  readonly id: string;
  readonly kind: "preset" | "vivid" | "soft" | "strong";
  readonly light: string;
  /** The icon's ink on black, also available to the splash. */
  readonly dark: string;
}

export interface InkPair {
  /** `<primary id>_<secondary id>`, preserving existing preset pair ids. */
  readonly id: string;
  readonly primary: PaletteInk;
  readonly secondary: PaletteInk;
}

const SHIPPED_ICON_INK: Readonly<Record<string, string>> = {
  teal: "#14b7a6",
  ember: "#f5b83d",
};

/**
 * Nearest 8-bit sRGB colours to OKLCH hues 29°, 59°, … 359°, among all
 * 1,530 colours with HSV saturation and value both 1 (one channel 255, one 0).
 * Freeze the source hexes so resource ids and colours stay reproducible.
 */
const VIVID_SOURCES = [
  [29, "#ff0004"],
  [59, "#ff8e00"],
  [89, "#ffc900"],
  [119, "#ddff00"],
  [149, "#00ff71"],
  [179, "#00ffdf"],
  [209, "#00e5ff"],
  [239, "#00b1ff"],
  [269, "#2b00ff"],
  [299, "#9000ff"],
  [329, "#ff00fc"],
  [359, "#ff008b"],
] as const;

/**
 * The same for hues 39° and 49°, between red and amber (#1005): without them a
 * strong orange such as #ff5500 took red.
 */
const ORANGE_SOURCES = [
  [39, "#ff5600"],
  [49, "#ff7600"],
] as const;

const presetInk = (swatch: InkSwatch): PaletteInk => ({
  id: swatch.id,
  kind: "preset",
  light: swatch.light,
  dark: SHIPPED_ICON_INK[swatch.id] ?? swatch.dark,
});

const whiteSwatch = THEME_SWATCHES.primary.find((swatch) => swatch.id === WHITE_INK)!;

/** A vivid tone: its source hex with the app's custom-ink correction for each mode. */
const vividInk = ([hue, hex]: readonly [number, string]): PaletteInk => {
  const theme = themeFor(chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", hex));
  return {
    id: `vivid${hue}`,
    kind: "vivid",
    light: theme.light.accent,
    dark: theme.dark.accent,
  };
};

// 35 greedy additions on a 16-level RGB grid, minimising squared inkDistance
// after correction on black, plus pastel mint and pink. Store both mode tones to avoid startup work.
// IDs use the icon hex. Keep this order for Android splash style names.
const EXTRA_INKS: readonly PaletteInk[] = [
  { id: "ink858585", kind: "soft", light: "#222222", dark: "#858585" },
  { id: "ink44aa44", kind: "strong", light: "#307730", dark: "#44aa44" },
  { id: "inkb16ca7", kind: "soft", light: "#770066", dark: "#b16ca7" },
  { id: "ink6680cc", kind: "soft", light: "#3355bb", dark: "#6680cc" },
  { id: "inkcccccc", kind: "soft", light: "#666666", dark: "#cccccc" },
  { id: "inkc66a75", kind: "soft", light: "#aa2233", dark: "#c66a75" },
  { id: "ink999944", kind: "soft", light: "#6b6b30", dark: "#999944" },
  { id: "ink9475c2", kind: "soft", light: "#7759a4", dark: "#9475c2" },
  { id: "ink44dd44", kind: "strong", light: "#247424", dark: "#44dd44" },
  { id: "inkda46b5", kind: "strong", light: "#c70095", dark: "#da46b5" },
  { id: "ink599164", kind: "soft", light: "#005511", dark: "#599164" },
  { id: "inkbb7744", kind: "soft", light: "#915c35", dark: "#bb7744" },
  { id: "inkc152da", kind: "strong", light: "#aa11cc", dark: "#c152da" },
  { id: "ink88ddaa", kind: "soft", light: "#446f55", dark: "#88ddaa" },
  { id: "ink528ba8", kind: "soft", light: "#2f6e8e", dark: "#528ba8" },
  { id: "ink77ff44", kind: "strong", light: "#36731f", dark: "#77ff44" },
  { id: "ink77eeee", kind: "soft", light: "#397171", dark: "#77eeee" },
  { id: "ink4488ee", kind: "strong", light: "#3569b8", dark: "#4488ee" },
  { id: "inkee4466", kind: "strong", light: "#be3652", dark: "#ee4466" },
  { id: "inkbd6a8b", kind: "soft", light: "#96526d", dark: "#bd6a8b" },
  { id: "inkddffbb", kind: "soft", light: "#5e6c4f", dark: "#ddffbb" },
  { id: "inkaaaaaa", kind: "soft", light: "#666666", dark: "#aaaaaa" },
  { id: "ink44cc88", kind: "strong", light: "#27754e", dark: "#44cc88" },
  { id: "ink707aeb", kind: "strong", light: "#1122dd", dark: "#707aeb" },
  { id: "inkaa8844", kind: "soft", light: "#806633", dark: "#aa8844" },
  { id: "ink6b9046", kind: "soft", light: "#336600", dark: "#6b9046" },
  { id: "ink469090", kind: "soft", light: "#006666", dark: "#469090" },
  { id: "ink99bb33", kind: "strong", light: "#5c701f", dark: "#99bb33" },
  { id: "inkc16b52", kind: "soft", light: "#aa3311", dark: "#c16b52" },
  { id: "ink44bbcc", kind: "soft", light: "#29707a", dark: "#44bbcc" },
  { id: "ink55ffaa", kind: "strong", light: "#26734c", dark: "#55ffaa" },
  { id: "ink8080b5", kind: "soft", light: "#333388", dark: "#8080b5" },
  { id: "ink986ae8", kind: "strong", light: "#6622dd", dark: "#986ae8" },
  { id: "inkee44aa", kind: "strong", light: "#b33380", dark: "#ee44aa" },
  { id: "inkcccc33", kind: "strong", light: "#6b6b1b", dark: "#cccc33" },
  { id: "inkbdf2d5", kind: "soft", light: "#556d60", dark: "#bdf2d5" },
  { id: "inkf8c8dc", kind: "soft", light: "#765f69", dark: "#f8c8dc" },
];

/**
 * All 64 inks; both waves can use either group's former presets, any vivid
 * tone or the Default swatch's white. Splash style names count these places
 * and alias names use these ids, so an ink never moves: the presets left
 * Settings (#794) but keep their places, white came after the first vivid
 * tones (#793), and the oranges come after white (#1005).
 */
export const INK_PALETTE: readonly PaletteInk[] = [
  ...[...FORMER_INK_SWATCHES.primary, ...FORMER_INK_SWATCHES.secondary].map(presetInk),
  ...VIVID_SOURCES.map(vividInk),
  presetInk(whiteSwatch),
  ...ORANGE_SOURCES.map(vividInk),
  ...EXTRA_INKS,
];

const pairOf = (primary: PaletteInk, secondary: PaletteInk): InkPair => ({
  id: `${primary.id}_${secondary.id}`,
  primary,
  secondary,
});

/** Only build tools enumerate the 64 × 64 pairs. */
export const inkPairs = (): readonly InkPair[] =>
  INK_PALETTE.flatMap((primary) => INK_PALETTE.map((secondary) => pairOf(primary, secondary)));

export const inkPairById = (id: unknown): InkPair | undefined => {
  if (typeof id !== "string") return undefined;
  const parts = id.split("_");
  if (parts.length !== 2) return undefined;
  const primary = INK_PALETTE.find((ink) => ink.id === parts[0]);
  const secondary = INK_PALETTE.find((ink) => ink.id === parts[1]);
  return primary && secondary ? pairOf(primary, secondary) : undefined;
};

/** Below the soft presets' roughly 0.12 chroma, only presets and soft additions qualify. */
export const PASTEL_CHROMA_THRESHOLD = 0.12;

/**
 * A colour at least this light and at most this chromatic in OKLCH reads as
 * white: cream, ivory, beige and light greys take the white ink rather than a
 * pale preset, while peach, pastel pink and yellow keep their hue.
 */
const NEAR_WHITE = { lightness: 0.9, chroma: 0.06 } as const;

const white = INK_PALETTE.find((ink) => ink.id === WHITE_INK)!;

/** A former preset's ink, by the preset's dark tone (the colour it reads as now). */
const FORMER_INK: ReadonlyMap<string, PaletteInk> = new Map(
  [...FORMER_INK_SWATCHES.primary, ...FORMER_INK_SWATCHES.secondary].map((swatch) => [
    swatch.dark,
    INK_PALETTE.find((ink) => ink.id === swatch.id)!,
  ]),
);

/**
 * Default keeps white; a former preset's colour keeps that preset's ink, so
 * its icon stays; any other custom colour matches its corrected ink on the
 * icon's black ground: white when it's close to white, else the nearest other ink.
 */
export const inkPairFor = (choice: ThemeChoice): InkPair => {
  const theme = themeFor({ ...choice, dark: "black" });
  const pick = (group: InkGroup): PaletteInk => {
    const custom = group === "primary" ? choice.customPrimary : choice.customSecondary;
    if (choice[group] !== CUSTOM_INK || custom === null) return white;
    const former = FORMER_INK.get(custom);
    if (former !== undefined) return former;
    const hex = theme.dark[group === "primary" ? "accent" : "highlight"];
    const tone = toOklch(hex);
    if (tone.l >= NEAR_WHITE.lightness && tone.c <= NEAR_WHITE.chroma) return white;
    const candidates = INK_PALETTE.filter(
      (ink) =>
        ink.id !== WHITE_INK &&
        (tone.c >= PASTEL_CHROMA_THRESHOLD || ink.kind === "preset" || ink.kind === "soft"),
    );
    return candidates.reduce((best, ink) =>
      inkDistance(hex, ink.dark) < inkDistance(hex, best.dark) ? ink : best,
    );
  };
  const primary = pick("primary");
  const secondary = pick("secondary");
  return pairOf(primary, secondary);
};
