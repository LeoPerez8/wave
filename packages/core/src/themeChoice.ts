/**
 * Theme colours chosen in Settings: a background for each scheme, a primary
 * (accent) and a secondary (highlight). Light, Primary and Secondary can save
 * and apply custom colours; every other colour is derived so contrast holds.
 */

import { en, type Catalogue } from "./catalogueEn.ts";
import { readStoredRecord } from "./storedJson.ts";
import {
  hexToHsv,
  hsvToHex,
  luminance,
  mix,
  parseHexColour,
  toOklch,
  withLuminance,
  type Hsv,
} from "./colour.ts";
import { contrastRatio, groundGradient, PAGE_TOP_FADE } from "./palette.ts";
import {
  CONTRAST_REQUIREMENTS,
  DEFAULT_THEME,
  NIGHT_SLATE,
  type Theme,
  type ThemeColors,
} from "./theme.ts";

export type Scheme = "light" | "dark";

/** A background preset. */
export interface BackgroundSwatch {
  readonly id: string;
  readonly label: string;
  readonly colour: string;
}

/** A primary or secondary preset, with a tone for each scheme. */
export interface InkSwatch {
  readonly id: string;
  readonly label: string;
  readonly light: string;
  readonly dark: string;
}

/** The id of the Default swatch that leads Primary and Secondary: white in dark mode. */
export const WHITE_INK = "white";

/**
 * The Default swatch of Primary and Secondary. Its light tone is the text
 * colour of the light ground it sits on (this hex is fog's), so it reads.
 */
const DEFAULT_INK: InkSwatch = {
  id: WHITE_INK,
  label: en.settings.swatches.white,
  light: DEFAULT_THEME.light.foreground,
  dark: "#ffffff",
};

/**
 * The presets of each group; the first of each is the shipped theme. Primary
 * and Secondary offer only Default; saved and custom colours do the rest.
 */
export const THEME_SWATCHES: {
  readonly light: readonly BackgroundSwatch[];
  readonly dark: readonly BackgroundSwatch[];
  readonly primary: readonly InkSwatch[];
  readonly secondary: readonly InkSwatch[];
} = {
  light: [{ id: "fog", label: en.settings.swatches.fog, colour: DEFAULT_THEME.light.background }],
  dark: [{ id: "black", label: en.settings.swatches.black, colour: DEFAULT_THEME.dark.background }],
  primary: [DEFAULT_INK],
  secondary: [DEFAULT_INK],
};

/** Light background presets retired when the row gained custom colours (#1776). */
const FORMER_LIGHT_BACKGROUNDS: readonly BackgroundSwatch[] = [
  { id: "sand", label: en.settings.swatches.sand, colour: "#ede6da" },
  { id: "sage", label: en.settings.swatches.sage, colour: "#e1eadc" },
  { id: "blush", label: en.settings.swatches.blush, colour: "#f1e3e3" },
  { id: "lilac", label: en.settings.swatches.lilac, colour: "#e6e3f1" },
  { id: "paper", label: en.settings.swatches.paper, colour: "#f5f5f3" },
];

/** Dark background presets retired when the row gained custom colours (#1777). */
const FORMER_DARK_BACKGROUNDS: readonly BackgroundSwatch[] = [
  { id: "slate", label: en.settings.swatches.slate, colour: NIGHT_SLATE.background },
  { id: "graphite", label: en.settings.swatches.graphite, colour: "#141414" },
  { id: "navy", label: en.settings.swatches.navy, colour: "#0a0f1f" },
  { id: "forest", label: en.settings.swatches.forest, colour: "#0a130d" },
  { id: "plum", label: en.settings.swatches.plum, colour: "#140c17" },
];

/**
 * The primary and secondary presets Settings offered before saved colours
 * (#794). A stored choice of one reads as its dark tone, custom and saved;
 * the icon palette keeps their inks in place.
 */
export const FORMER_INK_SWATCHES: {
  readonly primary: readonly InkSwatch[];
  readonly secondary: readonly InkSwatch[];
} = {
  primary: [
    {
      id: "teal",
      label: en.settings.swatches.teal,
      light: DEFAULT_THEME.light.accent,
      dark: DEFAULT_THEME.dark.accent,
    },
    { id: "blue", label: en.settings.swatches.blue, light: "#1f5fb8", dark: "#7aaef5" },
    { id: "violet", label: en.settings.swatches.violet, light: "#5b4bb7", dark: "#a99af0" },
    { id: "green", label: en.settings.swatches.green, light: "#2f6b1f", dark: "#8fcf6e" },
    { id: "rose", label: en.settings.swatches.rose, light: "#a8325e", dark: "#f08cb0" },
    { id: "lime", label: en.settings.swatches.lime, light: "#8cc63f", dark: "#b5e36b" },
  ],
  secondary: [
    {
      id: "ember",
      label: en.settings.swatches.ember,
      light: DEFAULT_THEME.light.highlight,
      dark: DEFAULT_THEME.dark.highlight,
    },
    { id: "gold", label: en.settings.swatches.gold, light: "#866600", dark: "#e8c454" },
    { id: "coral", label: en.settings.swatches.coral, light: "#b2402c", dark: "#f5917e" },
    { id: "magenta", label: en.settings.swatches.magenta, light: "#9c2d8a", dark: "#e78fd6" },
    { id: "sky", label: en.settings.swatches.sky, light: "#1b6a93", dark: "#7cc4ea" },
    { id: "lemon", label: en.settings.swatches.lemon, light: "#f2d22e", dark: "#f5d742" },
  ],
};

/** A row of Settings › Theme. */
export type ThemeGroup = "light" | "dark" | "primary" | "secondary";

/**
 * The colours at the top of pages without a cover of their own, one per mode
 * (Colour at the Top of Pages › Custom colour, #1866). They live in the theme
 * choice to share its saved and custom colours, but they're not part of the
 * theme: they don't colour the app, its Reset or its icon.
 */
export type PageTopGroup = "topLight" | "topDark";

/** The page-top rows in the order Settings lists them: Light mode, then Dark mode. */
export const PAGE_TOP_GROUPS: readonly PageTopGroup[] = ["topLight", "topDark"];

/** The mode each page-top row colours. */
const PAGE_TOP_SCHEME: Readonly<Record<PageTopGroup, Scheme>> = {
  topLight: "light",
  topDark: "dark",
};

/** The id of the swatch that leads each page-top row: the theme's primary colour, followed. */
export const PAGE_TOP_PRIMARY = "primary";

/** The rows that take a custom colour. */
export type InkGroup = ThemeGroup | PageTopGroup;

const isPageTop = (group: InkGroup): group is PageTopGroup =>
  group === "topLight" || group === "topDark";

/** The id a custom-colour row takes while its colour applies. */
export const CUSTOM_INK = "custom";

/** The Light background picker's HSV limits; hue remains available around the ring. */
export const LIGHT_BACKGROUND_PICKER_RANGE = {
  minSaturation: 0.02,
  maxSaturation: 0.12,
  minValue: 0.92,
  maxValue: 1,
} as const;

/** The Dark background picker's HSV limits; hue remains available around the ring. */
export const DARK_BACKGROUND_PICKER_RANGE = {
  minSaturation: 0,
  maxSaturation: 0.72,
  minValue: 0.04,
  maxValue: 0.15,
} as const;

interface PickerRange {
  readonly minSaturation: number;
  readonly maxSaturation: number;
  readonly minValue: number;
  readonly maxValue: number;
}

/** Whether a colour lies in a picker range, allowing one 8-bit channel's rounding at each edge. */
const inPickerRange = (hex: string, range: PickerRange): boolean => {
  const colour = parseHexColour(hex);
  if (colour === null) return false;
  const { s, v } = hexToHsv(colour);
  return (
    s >= range.minSaturation - 0.005 &&
    s <= range.maxSaturation + 0.005 &&
    v >= range.minValue - 1 / 255 &&
    v <= range.maxValue + 1 / 255
  );
};

/** Whether a colour lies in the Light background picker's pale, lightly tinted range. */
export const lightBackgroundColourAllowed = (hex: string): boolean =>
  inPickerRange(hex, LIGHT_BACKGROUND_PICKER_RANGE);

/** Whether a colour lies in the Dark background picker's deep, lightly tinted range. */
export const darkBackgroundColourAllowed = (hex: string): boolean =>
  inPickerRange(hex, DARK_BACKGROUND_PICKER_RANGE);

export type BackgroundGroup = "light" | "dark";

/** The range check of each background row's picker. */
const BACKGROUND_ALLOWED: Readonly<Record<BackgroundGroup, (hex: string) => boolean>> = {
  light: (hex) => lightBackgroundColourAllowed(hex),
  dark: (hex) => darkBackgroundColourAllowed(hex),
};

const PICKER_RANGE: Readonly<
  Record<
    BackgroundGroup,
    typeof LIGHT_BACKGROUND_PICKER_RANGE | typeof DARK_BACKGROUND_PICKER_RANGE
  >
> = {
  light: LIGHT_BACKGROUND_PICKER_RANGE,
  dark: DARK_BACKGROUND_PICKER_RANGE,
};

/** How many steps toward the range's middle a rounded colour may take to land inside it. */
const PICKER_NUDGES = 20;

/**
 * The colour a background row's picker gives for `hsv`, `#rrggbb`: its hue,
 * with saturation and brightness held to the row's range. Always a colour the
 * row accepts, even where 8-bit rounding would step outside the range.
 */
export const backgroundPickerColour = (group: BackgroundGroup, hsv: Hsv): string => {
  const { minSaturation, maxSaturation, minValue, maxValue } = PICKER_RANGE[group];
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  const s = clamp(hsv.s, minSaturation, maxSaturation);
  const v = clamp(hsv.v, minValue, maxValue);
  const midS = (minSaturation + maxSaturation) / 2;
  const midV = (minValue + maxValue) / 2;
  for (let step = 0; step <= PICKER_NUDGES; step++) {
    const share = step / PICKER_NUDGES;
    const hex = hsvToHex({ h: hsv.h, s: s + (midS - s) * share, v: v + (midV - v) * share });
    if (BACKGROUND_ALLOWED[group](hex)) return hex;
  }
  return hsvToHex({ h: hsv.h, s: midS, v: midV });
};

/**
 * The chosen swatch id of each group, the custom colours (`#rrggbb`, or null
 * when none was picked), and each group's saved colours.
 * A custom colour is kept while Default or a saved colour is chosen, so its
 * swatch can be picked again. A saved colour applies as the custom colour,
 * which a Wave from before saved colours shows too, and the custom swatch's
 * own colour then waits in `unsavedPrimary` or `unsavedSecondary`.
 */
export interface ThemeChoice {
  readonly light: string;
  readonly dark: string;
  /** `WHITE_INK` (Default), or `CUSTOM_INK` for `customPrimary`. */
  readonly primary: string;
  /** `WHITE_INK` (Default), or `CUSTOM_INK` for `customSecondary`. */
  readonly secondary: string;
  readonly customPrimary: string | null;
  readonly customSecondary: string | null;
  readonly customLight: string | null;
  readonly customDark: string | null;
  /** Up to `MAX_SAVED_INKS` primaries, `#rrggbb`, in the order saved. */
  readonly savedPrimary: readonly string[];
  /** Up to `MAX_SAVED_INKS` secondaries, `#rrggbb`, in the order saved. */
  readonly savedSecondary: readonly string[];
  readonly savedLight: readonly string[];
  readonly savedDark: readonly string[];
  /**
   * The custom primary that isn't saved, kept for the custom swatch while a
   * saved colour applies (`customPrimary` holds that one); null otherwise.
   */
  readonly unsavedPrimary: string | null;
  /** As `unsavedPrimary`, for the secondary. */
  readonly unsavedSecondary: string | null;
  readonly unsavedLight: string | null;
  readonly unsavedDark: string | null;
  /** `PAGE_TOP_PRIMARY`, or `CUSTOM_INK` for `customTopLight`. */
  readonly topLight: string;
  /** `PAGE_TOP_PRIMARY`, or `CUSTOM_INK` for `customTopDark`. */
  readonly topDark: string;
  readonly customTopLight: string | null;
  readonly customTopDark: string | null;
  readonly savedTopLight: readonly string[];
  readonly savedTopDark: readonly string[];
  readonly unsavedTopLight: string | null;
  readonly unsavedTopDark: string | null;
}

/** How many colours each custom-colour row keeps. */
export const MAX_SAVED_INKS = 4;

const GROUPS: readonly ThemeGroup[] = ["light", "dark", "primary", "secondary"];

const INK_GROUPS: readonly InkGroup[] = [...GROUPS, ...PAGE_TOP_GROUPS];

/** Where each custom-colour row keeps its custom colour. */
const CUSTOM_FIELD = {
  light: "customLight",
  dark: "customDark",
  primary: "customPrimary",
  secondary: "customSecondary",
  topLight: "customTopLight",
  topDark: "customTopDark",
} as const satisfies Record<InkGroup, keyof ThemeChoice>;

/** Where each custom-colour row keeps its saved colours. */
const SAVED_FIELD = {
  light: "savedLight",
  dark: "savedDark",
  primary: "savedPrimary",
  secondary: "savedSecondary",
  topLight: "savedTopLight",
  topDark: "savedTopDark",
} as const satisfies Record<InkGroup, keyof ThemeChoice>;

/** Where each custom-colour row keeps its custom colour while a saved one applies. */
const UNSAVED_FIELD = {
  light: "unsavedLight",
  dark: "unsavedDark",
  primary: "unsavedPrimary",
  secondary: "unsavedSecondary",
  topLight: "unsavedTopLight",
  topDark: "unsavedTopDark",
} as const satisfies Record<InkGroup, keyof ThemeChoice>;

const defaultId = (group: InkGroup): string =>
  isPageTop(group) ? PAGE_TOP_PRIMARY : (THEME_SWATCHES[group][0]?.id ?? "");

export const DEFAULT_THEME_CHOICE: ThemeChoice = {
  light: defaultId("light"),
  dark: defaultId("dark"),
  primary: defaultId("primary"),
  secondary: defaultId("secondary"),
  customPrimary: null,
  customSecondary: null,
  customLight: null,
  customDark: null,
  savedPrimary: [],
  savedSecondary: [],
  savedLight: [],
  savedDark: [],
  unsavedPrimary: null,
  unsavedSecondary: null,
  unsavedLight: null,
  unsavedDark: null,
  topLight: PAGE_TOP_PRIMARY,
  topDark: PAGE_TOP_PRIMARY,
  customTopLight: null,
  customTopDark: null,
  savedTopLight: [],
  savedTopDark: [],
  unsavedTopLight: null,
  unsavedTopDark: null,
};

const has = (group: InkGroup, id: unknown): id is string =>
  isPageTop(group)
    ? id === PAGE_TOP_PRIMARY
    : THEME_SWATCHES[group].some((swatch) => swatch.id === id);

/** A stored colour as `#rrggbb`, or null when it isn't one. */
const storedHex = (value: unknown): string | null =>
  typeof value === "string" ? parseHexColour(value) : null;

/** Each colour once, in order, at most `MAX_SAVED_INKS`. */
const savedList = (colours: readonly (string | null)[]): readonly string[] =>
  [...new Set(colours.filter((colour) => colour !== null))].slice(0, MAX_SAVED_INKS);

/**
 * `choice` keeping `unsaved` as the group's unsaved colour where it has a
 * place: a saved colour other than it applies, and it isn't saved itself.
 */
const withUnsaved = (choice: ThemeChoice, group: InkGroup, unsaved: string | null): ThemeChoice => {
  const custom = choice[CUSTOM_FIELD[group]];
  const saved = choice[SAVED_FIELD[group]];
  const kept =
    unsaved !== null &&
    choice[group] === CUSTOM_INK &&
    custom !== null &&
    custom !== unsaved &&
    saved.includes(custom) &&
    !saved.includes(unsaved);
  return { ...choice, [UNSAVED_FIELD[group]]: kept ? unsaved : null };
};

/** The colour the group's custom swatch holds, or null with none picked. */
const customSwatchColour = (choice: ThemeChoice, group: InkGroup): string | null =>
  choice[UNSAVED_FIELD[group]] ?? choice[CUSTOM_FIELD[group]];

/** The group's saved colours as `record` stores them; null when it has no list. */
const storedSaved = (
  record: Readonly<Record<string, unknown>>,
  group: InkGroup,
): readonly (string | null)[] | null => {
  const listed = record[SAVED_FIELD[group]];
  return Array.isArray(listed) ? listed.map(storedHex) : null;
};

/**
 * The theme choice from a stored record, each group's saved colours from
 * `saved` (given the custom colour a former preset kept, else null). Retired
 * presets read as their former colour, custom and saved first.
 */
const readRecord = (
  record: Readonly<Record<string, unknown>>,
  saved: (group: InkGroup, kept: string | null) => readonly (string | null)[],
): ThemeChoice => {
  const read = (group: InkGroup) => {
    const kept = storedHex(record[CUSTOM_FIELD[group]]);
    const former = isPageTop(group)
      ? undefined
      : group === "light"
        ? FORMER_LIGHT_BACKGROUNDS.find((swatch) => swatch.id === record[group])
        : group === "dark"
          ? FORMER_DARK_BACKGROUNDS.find((swatch) => swatch.id === record[group])
          : FORMER_INK_SWATCHES[group].find((swatch) => swatch.id === record[group]);
    if (former !== undefined) {
      const colour =
        group === "light" || group === "dark"
          ? (former as BackgroundSwatch).colour
          : (former as InkSwatch).dark;
      return {
        id: CUSTOM_INK,
        custom: colour,
        saved: savedList([colour, ...saved(group, kept)]),
      };
    }
    const id = record[group];
    const custom = id === CUSTOM_INK && kept !== null;
    return {
      id: custom ? CUSTOM_INK : has(group, id) ? id : DEFAULT_THEME_CHOICE[group],
      custom: kept,
      saved: savedList(saved(group, null)),
    };
  };
  const light = read("light");
  const dark = read("dark");
  const primary = read("primary");
  const secondary = read("secondary");
  const topLight = read("topLight");
  const topDark = read("topDark");
  const choice: ThemeChoice = {
    light: light.id,
    dark: dark.id,
    customLight: light.custom,
    customDark: dark.custom,
    primary: primary.id,
    secondary: secondary.id,
    customPrimary: primary.custom,
    customSecondary: secondary.custom,
    savedLight: light.saved,
    savedDark: dark.saved,
    savedPrimary: primary.saved,
    savedSecondary: secondary.saved,
    unsavedLight: null,
    unsavedDark: null,
    unsavedPrimary: null,
    unsavedSecondary: null,
    topLight: topLight.id,
    topDark: topDark.id,
    customTopLight: topLight.custom,
    customTopDark: topDark.custom,
    savedTopLight: topLight.saved,
    savedTopDark: topDark.saved,
    unsavedTopLight: null,
    unsavedTopDark: null,
  };
  return INK_GROUPS.reduce(
    (kept, group) => withUnsaved(kept, group, storedHex(record[UNSAVED_FIELD[group]])),
    choice,
  );
};

/** `choice` with `from`'s page-top colours, every field of both rows. */
const withPageTopOf = (choice: ThemeChoice, from: ThemeChoice): ThemeChoice => {
  const kept: Record<string, unknown> = { ...choice };
  for (const group of PAGE_TOP_GROUPS)
    for (const field of [group, CUSTOM_FIELD[group], SAVED_FIELD[group], UNSAVED_FIELD[group]])
      kept[field] = from[field];
  return kept as unknown as ThemeChoice;
};

/** `choice` with both page-top rows on the Primary colour swatch, each custom swatch keeping its colour. */
const topOnPrimary = (choice: ThemeChoice): ThemeChoice =>
  PAGE_TOP_GROUPS.reduce<ThemeChoice>(
    (kept, group) => ({
      ...kept,
      [group]: PAGE_TOP_PRIMARY,
      [CUSTOM_FIELD[group]]: customSwatchColour(choice, group),
      [UNSAVED_FIELD[group]]: null,
    }),
    choice,
  );

/**
 * The theme choice from its stored JSON; anything missing or unknown is its
 * default. A former preset (`FORMER_INK_SWATCHES`) reads as its dark tone,
 * custom and first saved, ahead of the custom colour it kept, so nothing on
 * screen changes and the colour can be picked again.
 */
export const readThemeChoice = (stored: string | null): ThemeChoice => {
  const record = readStoredRecord(stored);
  return readRecord(record, (group, kept) => [kept, ...(storedSaved(record, group) ?? [])]);
};

/**
 * A theme choice pulled from the Wave account, read over this phone's
 * `current` one. A Wave from before saved colours pushes none: where the
 * pulled record has no saved list, the group keeps this phone's, after a
 * former preset's colour as on an update, rather than losing them.
 */
export const pulledThemeChoice = (stored: string | null, current: ThemeChoice): ThemeChoice => {
  const record = readStoredRecord(stored);
  const pulled = readRecord(record, (group, kept) => {
    const saved = storedSaved(record, group);
    return saved === null ? current[SAVED_FIELD[group]] : [kept, ...saved];
  });
  // A Wave from before the page-top colours (or a Look saved then) holds none: this phone's stay.
  return PAGE_TOP_GROUPS.some((group) => Object.hasOwn(record, group))
    ? pulled
    : withPageTopOf(pulled, current);
};

/** `choice`'s colours with `from`'s saved ones; each custom swatch keeps its colour where it still has a place. */
const withSavedOf = (choice: ThemeChoice, from: ThemeChoice): ThemeChoice => {
  const saved = INK_GROUPS.reduce<ThemeChoice>(
    (kept, group) => ({ ...kept, [SAVED_FIELD[group]]: from[SAVED_FIELD[group]] }),
    choice,
  );
  return INK_GROUPS.reduce<ThemeChoice>(
    (kept, group) => withUnsaved(kept, group, customSwatchColour(choice, group)),
    saved,
  );
};

/**
 * A Look's stored theme choice as it applies over this phone's `current` one: the Look's
 * colours with this phone's saved colours, which a Look never changes. The custom swatch keeps
 * the Look's colour where it still has a place. Fields this Wave doesn't know are kept.
 */
export const lookThemeRecord = (
  stored: Readonly<Record<string, unknown>>,
  current: ThemeChoice,
): Readonly<Record<string, unknown>> => {
  // A Look saved before the page-top colours (#1866) holds none: it was saved when its top was
  // its primary colour, so it shows that, with this phone's colours kept on the custom swatch.
  const look = PAGE_TOP_GROUPS.some((group) => Object.hasOwn(stored, group))
    ? readThemeChoice(JSON.stringify(stored))
    : withPageTopOf(readThemeChoice(JSON.stringify(stored)), topOnPrimary(current));
  return { ...stored, ...withSavedOf(look, current) };
};

/** What this phone holds when Wave starts, for `storedThemeOnStart`. */
export interface StartingThemeState {
  /** The stored theme choice (`settings.theme`); null when none was ever stored. */
  readonly storedTheme: string | null;
  /** The stored launcher icon's id; null until this Wave first applied a theme. */
  readonly storedIcon: string | null;
  /** Whether an earlier Wave saved a launch theme natively, as it did on every start. */
  readonly launchThemeSaved: boolean;
}

/**
 * The theme to store before the first read, or null to leave it. Teal over
 * Ember was the default before white, and an install from then with nothing
 * stored shows it: it keeps it, stored as those former presets read now
 * (custom and saved), while a fresh install starts on white. Once this Wave
 * has stored the icon, nothing stored means white was kept.
 */
export const storedThemeOnStart = ({
  storedTheme,
  storedIcon,
  launchThemeSaved,
}: StartingThemeState): string | null =>
  storedTheme === null && storedIcon === null && launchThemeSaved
    ? JSON.stringify(
        readThemeChoice(
          JSON.stringify({ ...DEFAULT_THEME_CHOICE, primary: "teal", secondary: "ember" }),
        ),
      )
    : null;

/**
 * Whether `choice` is the shipped theme with no custom colour kept (nothing to
 * reset). Saved colours don't count: Reset keeps them.
 */
export const isDefaultThemeChoice = (choice: ThemeChoice): boolean =>
  GROUPS.every((group) => choice[group] === DEFAULT_THEME_CHOICE[group]) &&
  choice.customPrimary === null &&
  choice.customSecondary === null &&
  choice.customLight === null &&
  choice.customDark === null &&
  choice.unsavedPrimary === null &&
  choice.unsavedSecondary === null &&
  choice.unsavedLight === null &&
  choice.unsavedDark === null;

/** The shipped theme with `choice`'s saved colours and page-top colours (Reset to defaults). */
export const resetThemeChoice = (choice: ThemeChoice): ThemeChoice =>
  withPageTopOf(
    {
      ...DEFAULT_THEME_CHOICE,
      savedPrimary: choice.savedPrimary,
      savedSecondary: choice.savedSecondary,
      savedLight: choice.savedLight,
      savedDark: choice.savedDark,
    },
    choice,
  );

/**
 * Undo of Reset to defaults: `choice` with the theme it was reset from, `before`. The saved and
 * page-top colours, which Reset keeps, stay as they are now. Unchanged once `choice` is no longer
 * the shipped theme.
 */
export const undoThemeChoiceReset = (choice: ThemeChoice, before: ThemeChoice): ThemeChoice =>
  isDefaultThemeChoice(choice) ? withPageTopOf(withSavedOf(before, choice), choice) : choice;

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((entry, index) => entry === b[index]);

/** Whether two choices keep [groups] the same: swatch, custom, unsaved and saved colours, in order. */
const sameGroups = (a: ThemeChoice, b: ThemeChoice, groups: readonly InkGroup[]): boolean =>
  groups.every(
    (group) =>
      a[group] === b[group] &&
      a[CUSTOM_FIELD[group]] === b[CUSTOM_FIELD[group]] &&
      a[UNSAVED_FIELD[group]] === b[UNSAVED_FIELD[group]] &&
      sameList(a[SAVED_FIELD[group]], b[SAVED_FIELD[group]]),
  );

/** Whether two choices pick and keep the same swatches and colours and save the same colours, in order. */
export const sameThemeChoice = (a: ThemeChoice, b: ThemeChoice): boolean =>
  sameGroups(a, b, INK_GROUPS);

/**
 * Whether two choices show the same colours: each row's swatch and custom colour. The saved
 * colours, and the custom colour kept aside while a saved one applies, don't count: they are
 * the phone's own, which a Look leaves as they are (`lookThemeRecord`).
 */
export const sameThemeColours = (a: ThemeChoice, b: ThemeChoice): boolean => showSame(a, b, GROUPS);

/** As `sameThemeColours`, for the page-top colours of both modes (#1866) instead of the theme's rows. */
export const samePageTopColours = (a: ThemeChoice, b: ThemeChoice): boolean =>
  showSame(a, b, PAGE_TOP_GROUPS);

const showSame = (a: ThemeChoice, b: ThemeChoice, groups: readonly InkGroup[]): boolean =>
  groups.every(
    (group) => a[group] === b[group] && a[CUSTOM_FIELD[group]] === b[CUSTOM_FIELD[group]],
  );

/**
 * How close two colours look, in OKLCH. Hue counts in full; lightness and
 * chroma count for half. Used by the launcher and splash ink palette.
 */
export const inkDistance = (a: string, b: string): number => {
  const [x, y] = [toOklch(a), toOklch(b)];
  const hue = 2 * Math.sqrt(x.c * y.c) * Math.sin((x.h - y.h) / 2);
  return Math.hypot(0.5 * (x.l - y.l), 0.5 * (x.c - y.c), hue);
};

const background = (choice: ThemeChoice, scheme: Scheme): string => {
  if (scheme === "light" && choice.light === CUSTOM_INK && choice.customLight !== null)
    return choice.customLight;
  if (scheme === "dark" && choice.dark === CUSTOM_INK && choice.customDark !== null)
    return choice.customDark;
  return (
    THEME_SWATCHES[scheme].find((swatch) => swatch.id === choice[scheme])?.colour ??
    DEFAULT_THEME[scheme].background
  );
};

/** The token each ink group colours. */
type AccentGroup = "primary" | "secondary";
const INK_TOKEN = { primary: "accent", secondary: "highlight" } as const satisfies Record<
  AccentGroup,
  keyof ThemeColors
>;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** A former preset's light tone, by its dark tone (the colour it reads as now). */
const FORMER_LIGHT_TONE: ReadonlyMap<string, string> = new Map(
  [...FORMER_INK_SWATCHES.primary, ...FORMER_INK_SWATCHES.secondary].map((swatch) => [
    swatch.dark,
    swatch.light,
  ]),
);

/**
 * The ink a group asks for before readability: its custom colour (a former
 * preset's colour keeps that preset's light tone), or its swatch's tone for
 * `scheme`; null for the Default swatch in light mode, which takes the
 * ground's text colour.
 */
const ink = (choice: ThemeChoice, group: AccentGroup, scheme: Scheme): string | null => {
  const custom = choice[CUSTOM_FIELD[group]];
  if (choice[group] === CUSTOM_INK && custom !== null)
    return scheme === "light" ? (FORMER_LIGHT_TONE.get(custom) ?? custom) : custom;
  if (choice[group] === WHITE_INK && scheme === "light") return null;
  const swatch =
    THEME_SWATCHES[group].find((candidate) => candidate.id === choice[group]) ??
    THEME_SWATCHES[group][0];
  return swatch?.[scheme] ?? DEFAULT_THEME[scheme][INK_TOKEN[group]];
};

/** The neutral tokens, laid out from the background. */
const NEUTRALS = [
  "grouped",
  "surface",
  "fill",
  "separator",
  "foreground",
  "secondary",
  "tertiary",
] as const;

/** Text-like neutrals keep at most this chroma, so a strongly tinted ground doesn't tint the text. */
const MAX_NEUTRAL_CHROMA = 0.05;

/**
 * The hand-tuned schemes of each mode. The last is the reference the other
 * grounds are derived from: fog in light, Night Slate in dark (true black has
 * no hue to carry over to a tinted ground).
 */
const TUNED: Record<Scheme, readonly ThemeColors[]> = {
  light: [DEFAULT_THEME.light],
  dark: [DEFAULT_THEME.dark, NIGHT_SLATE],
};

/**
 * A hand-tuned scheme on `ground` if there is one; otherwise each neutral
 * keeps the contrast it has against the reference ground, on the same side
 * (lighter or darker), in the new ground's hue. Contrast rather than fixed
 * lightness steps, so cards stand off a very dark ground as well as a pale one.
 */
const deriveNeutrals = (scheme: Scheme, ground: string): Mutable<ThemeColors> => {
  const tuned = TUNED[scheme].find((colours) => colours.background === ground.toLowerCase());
  if (tuned !== undefined) return { ...tuned };
  const base = TUNED[scheme].at(-1) ?? DEFAULT_THEME[scheme];
  const groundY = luminance(ground);
  const groundTone = toOklch(ground);
  const baseTone = toOklch(base.background);
  const result: Mutable<ThemeColors> = { ...base, background: ground };
  for (const token of NEUTRALS) {
    const reference = base[token];
    if (reference === base.background) {
      result[token] = ground;
      continue;
    }
    const ratio = contrastRatio(reference, base.background);
    const lighter = luminance(reference) > luminance(base.background);
    const target = lighter ? ratio * (groundY + 0.05) - 0.05 : (groundY + 0.05) / ratio - 0.05;
    const chromaShare = baseTone.c === 0 ? 1 : toOklch(reference).c / baseTone.c;
    const chroma = Math.min(MAX_NEUTRAL_CHROMA, groundTone.c * chromaShare);
    result[token] = withLuminance(target, groundTone.h, chroma);
  }
  return result;
};

const BLACK = "#000000";
const WHITE = "#ffffff";

/** How finely an ink is pushed toward black or white until it reads. */
const READABLE_STEPS = 40;

/** `colour`, moved the least way toward black (light) or white (dark) that meets `minimum` on every ground. */
const readable = (
  colour: string,
  grounds: readonly string[],
  minimum: number,
  scheme: Scheme,
): string => {
  const extreme = scheme === "light" ? BLACK : WHITE;
  for (let step = 0; step <= READABLE_STEPS; step++) {
    const candidate = mix(colour, extreme, step / READABLE_STEPS);
    if (grounds.every((ground) => contrastRatio(candidate, ground) >= minimum)) return candidate;
  }
  return extreme;
};

/** One scheme's colours for a background, primary and secondary (null: the text colour). */
const deriveScheme = (
  scheme: Scheme,
  ground: string,
  accent: string | null,
  highlight: string | null,
): ThemeColors => {
  const neutrals = deriveNeutrals(scheme, ground);
  const colours: Mutable<ThemeColors> = {
    ...neutrals,
    accent: accent ?? neutrals.foreground,
    highlight: highlight ?? neutrals.foreground,
    destructive: DEFAULT_THEME[scheme].destructive,
  };
  for (const { ink: token, on, minimum } of CONTRAST_REQUIREMENTS) {
    if (token === "on-accent") continue;
    colours[token] = readable(
      colours[token],
      on.map((under) => colours[under]),
      minimum,
      scheme,
    );
  }
  // Text on an accent fill is the lightest ground (light) or the ground itself (dark).
  colours["on-accent"] = scheme === "light" ? colours.surface : colours.background;
  // The dialog veil darkens: with the text colour in light mode, the ground in dark.
  colours.scrim = scheme === "light" ? colours.foreground : colours.background;
  return colours;
};

/** The full theme for a choice: both schemes, everything derived and readable. */
export const themeFor = (choice: ThemeChoice): Theme => {
  const scheme = (name: Scheme): ThemeColors =>
    deriveScheme(
      name,
      background(choice, name),
      ink(choice, "primary", name),
      ink(choice, "secondary", name),
    );
  return { light: scheme("light"), dark: scheme("dark") };
};

const markOn = (colour: string): string =>
  contrastRatio(BLACK, colour) >= contrastRatio(WHITE, colour) ? BLACK : WHITE;

/**
 * Whether `hex` can apply as `group`'s custom colour: any colour for Primary
 * and Secondary, one in the picker's range for a background, or one the row
 * already keeps (a former preset) even outside it. False for text that isn't
 * a colour.
 */
export const customInkAllowed = (choice: ThemeChoice, group: InkGroup, hex: string): boolean => {
  const colour = parseHexColour(hex);
  if (colour === null) return false;
  const allowed = BACKGROUND_ALLOWED[group as BackgroundGroup];
  return (
    allowed === undefined ||
    allowed(colour) ||
    choice[CUSTOM_FIELD[group]] === colour ||
    choice[SAVED_FIELD[group]].includes(colour)
  );
};

/**
 * `choice` with `hex` (`#rrggbb` or `#rgb`, as `parseHexColour` reads it) as
 * the group's custom colour, chosen (Done in the picker): it replaces the
 * custom swatch's colour. Unchanged when `hex` isn't a colour.
 */
export const chooseCustomInk = (choice: ThemeChoice, group: InkGroup, hex: string): ThemeChoice => {
  const colour = parseHexColour(hex);
  if (colour === null || !customInkAllowed(choice, group, colour)) return choice;
  return {
    ...choice,
    [group]: CUSTOM_INK,
    [CUSTOM_FIELD[group]]: colour,
    [UNSAVED_FIELD[group]]: null,
  };
};

/**
 * `choice` with the saved colour `hex` chosen (a tap on its swatch). The
 * custom swatch keeps its colour, as it does when Default is chosen. A colour
 * that isn't saved applies as `chooseCustomInk` would.
 */
export const chooseSavedInk = (choice: ThemeChoice, group: InkGroup, hex: string): ThemeChoice => {
  const colour = parseHexColour(hex);
  if (colour === null || !choice[SAVED_FIELD[group]].includes(colour))
    return chooseCustomInk(choice, group, hex);
  const custom = customSwatchColour(choice, group);
  return withUnsaved(chooseCustomInk(choice, group, colour), group, custom);
};

/**
 * `choice` with the swatch `id` chosen for `group` (an unknown id lands on
 * the default). Default keeps the custom swatch's colour, so it can be
 * picked again.
 */
export const chooseThemeSwatch = (
  choice: ThemeChoice,
  group: InkGroup,
  id: string,
): ThemeChoice => {
  const kept = {
    [CUSTOM_FIELD[group]]: customSwatchColour(choice, group),
    [UNSAVED_FIELD[group]]: null,
  };
  return readThemeChoice(JSON.stringify({ ...choice, ...kept, [group]: id }));
};

/** What Save would do with a colour: save it, or why not. */
export type InkSaveState = "ready" | "saved" | "full" | "invalid";

/** Whether `hex` can join the group's saved colours: not when it isn't a colour, is saved or the row is full. */
export const inkSaveState = (choice: ThemeChoice, group: InkGroup, hex: string): InkSaveState => {
  const colour = parseHexColour(hex);
  const saved = choice[SAVED_FIELD[group]];
  if (colour === null) return "invalid";
  if (saved.includes(colour)) return "saved";
  if (group === "light" && !lightBackgroundColourAllowed(colour)) return "invalid";
  if (group === "dark" && !darkBackgroundColourAllowed(colour)) return "invalid";
  return saved.length >= MAX_SAVED_INKS ? "full" : "ready";
};

/**
 * `choice` with `hex` saved after the group's saved colours, without applying
 * it (Save in the picker). Unchanged unless `inkSaveState` is ready.
 */
export const saveInk = (choice: ThemeChoice, group: InkGroup, hex: string): ThemeChoice => {
  const colour = parseHexColour(hex);
  if (colour === null || inkSaveState(choice, group, colour) !== "ready") return choice;
  const saved = { ...choice, [SAVED_FIELD[group]]: [...choice[SAVED_FIELD[group]], colour] };
  return withUnsaved(saved, group, choice[UNSAVED_FIELD[group]]);
};

/**
 * `choice` without `hex` among the group's saved colours. The colours in use
 * stay: a removed colour that applies goes on as the custom colour, in place
 * of an unsaved one the custom swatch kept.
 */
export const removeSavedInk = (choice: ThemeChoice, group: InkGroup, hex: string): ThemeChoice => {
  const colour = parseHexColour(hex);
  const saved = choice[SAVED_FIELD[group]];
  if (colour === null || !saved.includes(colour)) return choice;
  const removed = { ...choice, [SAVED_FIELD[group]]: saved.filter((entry) => entry !== colour) };
  return withUnsaved(removed, group, choice[UNSAVED_FIELD[group]]);
};

/**
 * Undo of `removeSavedInk`: `choice` with `hex` saved again where it was in `before`, the choice
 * it was removed from. The custom swatch gets back the colour it kept then, unless it holds
 * another by now. Unchanged when the colour was saved again since or the row is full.
 */
export const restoreSavedInk = (
  choice: ThemeChoice,
  before: ThemeChoice,
  group: InkGroup,
  hex: string,
): ThemeChoice => {
  const colour = parseHexColour(hex);
  const saved = choice[SAVED_FIELD[group]];
  const place = before[SAVED_FIELD[group]].findIndex((entry) => entry === colour);
  if (colour === null || place < 0 || saved.includes(colour) || saved.length >= MAX_SAVED_INKS)
    return choice;
  const restored = { ...choice, [SAVED_FIELD[group]]: saved.toSpliced(place, 0, colour) };
  // Removing the colour in use left it on the custom swatch, in place of the one kept there.
  const custom = customSwatchColour(choice, group);
  const swatch = custom === colour ? (before[UNSAVED_FIELD[group]] ?? custom) : custom;
  return choice[group] === CUSTOM_INK
    ? withUnsaved(restored, group, swatch)
    : { ...restored, [CUSTOM_FIELD[group]]: swatch };
};

/** A custom colour as it would apply in one mode. */
export interface CustomInkPreview {
  /** The colour that applies, readability adjustments included. */
  readonly colour: string;
  /** The mode's background, the colour it has to read on. */
  readonly ground: string;
  /** Whether `colour` was deepened or brightened from the pick to read. */
  readonly adjusted: boolean;
}

/**
 * What a custom colour would apply as in each mode, so the picker shows that
 * rather than the raw pick. A colour that isn't one previews the current theme.
 */
export const customInkPreview = (
  choice: ThemeChoice,
  group: InkGroup,
  hex: string,
): { readonly light: CustomInkPreview; readonly dark: CustomInkPreview } => {
  const theme = themeFor(chooseCustomInk(choice, group, hex));
  const pick = parseHexColour(hex);
  if (isPageTop(group)) {
    const preview = (scheme: Scheme): CustomInkPreview => ({
      colour: pick ?? theme[scheme].accent,
      ground: theme[scheme].background,
      adjusted: false,
    });
    return { light: preview("light"), dark: preview("dark") };
  }
  if ((group === "light" || group === "dark") && pick !== null) {
    return {
      light:
        group === "light"
          ? { colour: pick, ground: DEFAULT_THEME.light.background, adjusted: false }
          : { colour: theme.light.foreground, ground: theme.light.background, adjusted: false },
      dark:
        group === "dark"
          ? { colour: pick, ground: DEFAULT_THEME.dark.background, adjusted: false }
          : { colour: theme.dark.foreground, ground: theme.dark.background, adjusted: false },
    };
  }
  if (group === "light" || group === "dark") {
    const ground = (scheme: Scheme): CustomInkPreview => ({
      colour: theme[scheme].background,
      ground: theme[scheme].background,
      adjusted: false,
    });
    return { light: ground("light"), dark: ground("dark") };
  }
  const preview = (scheme: Scheme): CustomInkPreview => {
    const colour = theme[scheme][INK_TOKEN[group]];
    return { colour, ground: theme[scheme].background, adjusted: pick !== null && colour !== pick };
  };
  return { light: preview("light"), dark: preview("dark") };
};

/** A swatch as Settings shows it: the colour it gives, and whether it's chosen. */
export interface ThemeSwatchOption {
  readonly id: string;
  readonly label: string;
  readonly colour: string;
  readonly selected: boolean;
  /** The check mark drawn on it when chosen: black or white, whichever reads better. */
  readonly mark: string;
}

/** A saved colour in a background, Primary or Secondary row. */
export interface SavedSwatchOption {
  /** The colour as saved, `#rrggbb`: what a tap applies and Remove takes out. */
  readonly hex: string;
  /** The colour as it would apply in the scheme. */
  readonly colour: string;
  /** Whether it's the group's colour now. */
  readonly selected: boolean;
  /** The check mark's colour on `colour`. */
  readonly mark: string;
}

/** The custom swatch that ends a background, Primary or Secondary row. */
export interface CustomSwatchOption {
  /** The kept custom colour as picked, where the picker opens; null until one is picked. */
  readonly picked: string | null;
  /**
   * The kept custom colour as it would apply in the scheme; null until one is
   * picked, and while it's a saved colour, whose swatch shows it.
   */
  readonly colour: string | null;
  readonly selected: boolean;
  /** The check mark's colour on `colour`; null with no colour. */
  readonly mark: string | null;
}

export interface ThemeSwatchRow {
  readonly group: InkGroup;
  readonly swatches: readonly ThemeSwatchOption[];
  /** The saved colours, after the swatches. */
  readonly saved: readonly SavedSwatchOption[];
  /** The custom swatch. */
  readonly custom: CustomSwatchOption | null;
}

/** The custom colour a group applies now, or null while it's on Default. */
const chosenCustom = (choice: ThemeChoice, group: InkGroup): string | null =>
  choice[group] === CUSTOM_INK ? choice[CUSTOM_FIELD[group]] : null;

const savedSwatches = (
  choice: ThemeChoice,
  group: InkGroup,
  scheme: Scheme,
): readonly SavedSwatchOption[] =>
  choice[SAVED_FIELD[group]].map((hex) => {
    const colour =
      group === "light" || group === "dark" || isPageTop(group)
        ? hex
        : customInkPreview(choice, group, hex)[scheme].colour;
    return { hex, colour, selected: chosenCustom(choice, group) === hex, mark: markOn(colour) };
  });

const customSwatch = (choice: ThemeChoice, group: InkGroup, scheme: Scheme): CustomSwatchOption => {
  const kept = customSwatchColour(choice, group);
  const saved = kept !== null && choice[SAVED_FIELD[group]].includes(kept);
  const colour =
    kept === null || saved
      ? null
      : group === "light" || group === "dark" || isPageTop(group)
        ? kept
        : customInkPreview(choice, group, kept)[scheme].colour;
  return {
    picked: kept,
    colour,
    selected: choice[group] === CUSTOM_INK && kept === choice[CUSTOM_FIELD[group]] && !saved,
    mark: colour === null ? null : markOn(colour),
  };
};

/** A swatch's name in [catalogue]'s language; a swatch Wave no longer offers keeps its stored label. */
const swatchLabel = (
  swatch: { readonly id: string; readonly label: string },
  catalogue: Catalogue = en,
): string =>
  Object.hasOwn(catalogue.settings.swatches, swatch.id)
    ? catalogue.settings.swatches[swatch.id as keyof Catalogue["settings"]["swatches"]]
    : swatch.label;

/**
 * The four swatch rows for Settings. Both backgrounds, Primary and Secondary
 * show Default, saved colours and Custom.
 */
export const themeSwatchRows = (
  choice: ThemeChoice,
  scheme: Scheme,
  catalogue: Catalogue = en,
): readonly ThemeSwatchRow[] =>
  GROUPS.map((group) => ({
    group,
    swatches: THEME_SWATCHES[group].map((swatch) => {
      const theme = themeFor({ ...choice, [group]: swatch.id });
      const colour =
        group === "primary" || group === "secondary"
          ? theme[scheme][INK_TOKEN[group]]
          : theme[group].background;
      return {
        id: swatch.id,
        label: swatchLabel(swatch, catalogue),
        colour,
        selected: choice[group] === swatch.id,
        mark: markOn(colour),
      };
    }),
    saved: savedSwatches(choice, group, scheme),
    custom: customSwatch(choice, group, scheme),
  }));

/**
 * The colour the top of a page without a cover of its own takes in [scheme],
 * with Custom colour chosen: the row's custom or saved colour, or null on the
 * Primary colour swatch, where the theme's primary colour applies.
 */
export const pageTopCustomColour = (choice: ThemeChoice, scheme: Scheme): string | null => {
  const group = scheme === "light" ? "topLight" : "topDark";
  return chosenCustom(choice, group);
};

/**
 * The Light mode and Dark mode rows under Custom colour: Primary colour (the
 * theme's primary in that row's mode), the saved colours and the custom
 * swatch, each colour as picked; the page toning it is the picker's to show.
 */
export const pageTopSwatchRows = (
  choice: ThemeChoice,
  catalogue: Catalogue = en,
): readonly ThemeSwatchRow[] => {
  const theme = themeFor(choice);
  return PAGE_TOP_GROUPS.map((group) => {
    const scheme = PAGE_TOP_SCHEME[group];
    const colour = theme[scheme].accent;
    return {
      group,
      swatches: [
        {
          id: PAGE_TOP_PRIMARY,
          label: catalogue.settings.primaryColour,
          colour,
          selected: choice[group] === PAGE_TOP_PRIMARY,
          mark: markOn(colour),
        },
      ],
      saved: savedSwatches(choice, group, scheme),
      custom: customSwatch(choice, group, scheme),
    };
  });
};

/** How a colour looks at the top of a page in one mode: the tint, the mode's ground and its text. */
export interface PageTopTint {
  readonly tint: string;
  readonly ground: string;
  readonly ink: string;
}

/**
 * The tint [hex] gives at the very top of a page in [scheme] (the page-top
 * gradient's first stop, toned as a cover's colour is), with that mode's
 * ground and text, so the picker shows what Done gives.
 */
export const pageTopTint = (choice: ThemeChoice, scheme: Scheme, hex: string): PageTopTint => {
  const colours = themeFor(choice)[scheme];
  // As the app draws it (`useThemedGround`): the inks, and the primary colour at the fade's own contrast.
  const [top] = groundGradient(
    { vibrant: parseHexColour(hex) ?? colours.accent },
    {
      scheme,
      ground: colours.background,
      ink: [colours.foreground, colours.secondary],
      primary: colours.accent,
    },
    PAGE_TOP_FADE,
  );
  return {
    tint: top?.color ?? colours.background,
    ground: colours.background,
    ink: colours.foreground,
  };
};
