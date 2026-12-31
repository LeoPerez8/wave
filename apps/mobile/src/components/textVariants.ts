import { keptLineHeight, type DrawnTextSizes } from "@wave/core";

/**
 * The type roles of DESIGN.md › Typography as named variants: each sets its
 * `global.css` size token, its weight and its tracking, and a tone sets one of
 * the semantic text colours. `Text` (`./Text.tsx`) draws them; this module
 * stays free of React Native so its table is tested against DESIGN.md.
 */

type Weight = 300 | 400 | 500 | 600;

/** Large Title's letter spacing, for a copy of one. */
export const LARGE_TITLE_TRACKING = -0.6;

/** Each role's weights, the first its own; DESIGN.md's hierarchy table lists the rest. */
const VARIANTS = {
  index: { size: "text-index", weights: [300] },
  largeTitle: { size: "text-large-title", weights: [300], tracking: LARGE_TITLE_TRACKING },
  title1: { size: "text-title1", weights: [300], tracking: -0.4 },
  albumTitle: { size: "text-album-title", weights: [300], tracking: -0.55 },
  title2: { size: "text-title2", weights: [400, 500] },
  title3: { size: "text-title3", weights: [400, 500] },
  body: { size: "text-body", weights: [400, 500, 600] },
  subheadline: { size: "text-subheadline", weights: [400, 500] },
  footnote: { size: "text-footnote", weights: [400, 500] },
  caption: { size: "text-caption", weights: [600, 500] },
  catalog: { size: "text-catalog uppercase", weights: [600], tracking: 1.4 },
  spine: { size: "text-spine", weights: [600], tracking: 0.7 },
} as const satisfies Record<
  string,
  { size: string; weights: readonly Weight[]; tracking?: number }
>;

type Variants = typeof VARIANTS;
export type TextVariant = keyof Variants;
/** The weights a variant may take. */
export type TextWeight<V extends TextVariant> = Variants[V]["weights"][number];

export const TEXT_VARIANTS = Object.keys(VARIANTS) as readonly TextVariant[];

/** The semantic colours text may take; tertiary is too faint for words. `none` leaves it to the caller. */
const TONES = {
  foreground: "text-foreground",
  secondary: "text-secondary",
  accent: "text-accent",
  highlight: "text-highlight",
  destructive: "text-destructive",
  onAccent: "text-on-accent",
  onRecap: "text-on-recap",
  none: "",
} as const;
export type TextTone = keyof typeof TONES;

/** A tone's colour class alone, for a run inside a line that keeps the line's role. */
export function toneClass(tone: TextTone): string {
  if (!Object.hasOwn(TONES, tone)) throw new Error(`${tone} is not a text tone`);
  return TONES[tone];
}

const WEIGHT_CLASS: Record<Weight, string> = {
  300: "font-light",
  400: "font-normal",
  500: "font-medium",
  600: "font-semibold",
};

export type TextOptions<V extends TextVariant> = {
  weight?: TextWeight<V> | undefined;
  tone?: TextTone | undefined;
  /** Tabular figures, for numbers that line up (durations, counts, slider values). */
  tabular?: boolean | undefined;
};

export type TextStyle = {
  readonly className: string;
  readonly style: {
    readonly letterSpacing?: number;
    readonly fontVariant?: readonly ["tabular-nums"];
  };
};

const cache = new Map<string, TextStyle>();

/** A variant's classes and style; the same choice always gets the same objects. */
export function textStyle<V extends TextVariant>(
  variant: V,
  options: TextOptions<V> = {},
): TextStyle {
  const { size, weights } = VARIANTS[variant];
  const tracking: number | undefined =
    "tracking" in VARIANTS[variant] ? VARIANTS[variant].tracking : undefined;
  const weight: Weight = options.weight ?? weights[0];
  const tone = options.tone ?? "foreground";
  const tabular = options.tabular === true;
  const key = `${variant} ${weight} ${tone} ${tabular}`;
  const known = cache.get(key);
  if (known !== undefined) return known;
  if (!(weights as readonly Weight[]).includes(weight))
    throw new Error(`${variant} text has no weight ${weight}`);
  if (!Object.hasOwn(TONES, tone)) throw new Error(`${tone} is not a text tone`);
  const made: TextStyle = {
    className: ["font-sans", size, WEIGHT_CLASS[weight], TONES[tone]].filter(Boolean).join(" "),
    style: {
      ...(tracking === undefined ? {} : { letterSpacing: tracking }),
      ...(tabular ? { fontVariant: ["tabular-nums"] as const } : {}),
    },
  };
  cache.set(key, made);
  return made;
}

/** Footnote's size at font scale 1 (`--text-footnote`), for widths measured ahead of layout. */
export const FOOTNOTE_SIZE = 13;
/** Body's (`--text-body`), for the same. */
export const BODY_SIZE = 16;
/** Subheadline's (`--text-subheadline`), for the same. */
export const SUBHEADLINE_SIZE = 15;
/** Caption's (`--text-caption`), for the same. */
export const CAPTION_SIZE = 12;
/** The index's (`--text-index`), for the same. */
export const INDEX_SIZE = 56;
/** A catalog line's (`--text-catalog`), for the same. */
export const CATALOG_SIZE = 12;
/** Title 1's (`--text-title1`), for the same. */
export const TITLE1_SIZE = 28;
/** Title 3's (`--text-title3`), for the same. */
export const TITLE3_SIZE = 20;
/** The light title beside an album cover, also used to predict its wrapping. */
export const ALBUM_TITLE = { fontSize: 23, lineHeight: 27 } as const;

/** The size and line height, at font scale 1, of the roles `heldText` holds back (global.css). */
const HELD_SIZES = {
  title3: { fontSize: TITLE3_SIZE, lineHeight: 26 },
  body: { fontSize: BODY_SIZE, lineHeight: 22 },
  footnote: { fontSize: FOOTNOTE_SIZE, lineHeight: 18 },
  caption: { fontSize: CAPTION_SIZE, lineHeight: 16 },
} as const;

/**
 * A role's text at [scale] where it has no room to grow by the whole [grown], how many times its
 * size the phone draws it at (Core's `drawnTextScale`); nothing to set while it has. It sets both sizes itself: Android's `maxFontSizeMultiplier` holds back the
 * letters and lets the line height grow on.
 */
export function heldText(role: keyof typeof HELD_SIZES, scale: number, grown: number) {
  if (scale === grown) return undefined;
  const { fontSize, lineHeight } = HELD_SIZES[role];
  return {
    allowFontScaling: false,
    style: { fontSize: fontSize * scale, lineHeight: lineHeight * scale },
  } as const;
}

/**
 * The size and line height of the roles whose line Android enlarges by less than their letters
 * (global.css): the titles. The smaller roles' lines keep room for theirs.
 */
const TITLE_SIZES: Partial<Record<TextVariant, { fontSize: number; lineHeight: number }>> = {
  title3: HELD_SIZES.title3,
  title2: { fontSize: 22, lineHeight: 28 },
  largeTitle: { fontSize: 26, lineHeight: 32 },
  title1: { fontSize: TITLE1_SIZE, lineHeight: 34 },
  albumTitle: ALBUM_TITLE,
  index: { fontSize: INDEX_SIZE, lineHeight: 64 },
};
const sameLine = {};

/** Whether [variant] takes `titleLine`: a title's role. */
export const isTitle = (variant: TextVariant): boolean => TITLE_SIZES[variant] !== undefined;

/**
 * The line a title's role takes where the phone draws text at [sizes], so large text cuts no
 * letter's foot (Core's `keptLineHeight`); nothing to set for another role.
 */
export const titleLine = (
  variant: TextVariant,
  sizes: DrawnTextSizes,
): { readonly lineHeight?: number } => {
  const type = TITLE_SIZES[variant];
  return type === undefined ? sameLine : { lineHeight: keptLineHeight(sizes, type) };
};

/** Large Title to Body 500, matching global.css at both ends of the scroll. */
export const LARGE_TITLE_SIZE = 26;
export const COMPACT_TITLE_SCALE = 16 / LARGE_TITLE_SIZE;

export function headerTitleStyle(scale: number) {
  "worklet";
  const fontSize = LARGE_TITLE_SIZE * scale;
  return {
    fontSize,
    lineHeight: fontSize + 6,
    fontWeight: scale <= COMPACT_TITLE_SCALE ? "500" : "300",
    letterSpacing:
      LARGE_TITLE_TRACKING * ((scale - COMPACT_TITLE_SCALE) / (1 - COMPACT_TITLE_SCALE)),
  } as const;
}
