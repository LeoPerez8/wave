/**
 * DJ's ranking choices (docs/spec.md, DJ): how far a DJ session strays from
 * the picked artists, the Magic Queue controls (New music, Artist variety,
 * Popularity and mood). They are DJ's own: a session
 * started from DJ carries them and ranks with them, whatever Discover's
 * sliders say, and changing them changes nothing of Discover's.
 */
import { en, type Catalogue } from "./catalogueEn.ts";
import {
  DEFAULT_MIX_SLIDERS,
  isSliderStep,
  type MixSliders,
  type MixSliderStep,
} from "./mixSliders.ts";
import { isRecord } from "./storedJson.ts";
import type { DiscoverMixLevel } from "./discoverMixLevels.ts";

/** Artist variety: how far a batch may stray from the selected artists. */
export type DjVariety = "low" | "close" | "medium" | "wide" | "high";

/** A sound profile; a session with none leaves the radio order alone. */
export type DjMood = "energetic" | "relaxing" | "upbeat";

/** The choices a DJ session ranks with. */
export interface DjSettings {
  readonly variety: DjVariety;
  /** New music, on Discover's scale: level n starts a session with n fifths new. */
  readonly newMusic: DiscoverMixLevel;
  /** Genre faithfulness, as the shared radio ranking takes it. */
  readonly faithfulness: MixSliderStep;
  /** Popularity, from hits (1) to deep cuts (5). */
  readonly popularity: MixSliderStep;
  /**
   * The sound profiles a batch takes turns among, each once, in the order
   * they were picked; none leaves the radio order alone. Saved as
   * `storedDjSettings` says.
   */
  readonly mood: readonly DjMood[];
}

/** DJ's choices before the owner adjusts any. */
export const DEFAULT_DJ_SETTINGS: DjSettings = {
  variety: "medium",
  newMusic: 3,
  faithfulness: DEFAULT_MIX_SLIDERS.faithfulness,
  popularity: DEFAULT_MIX_SLIDERS.popularity,
  mood: [],
};

const VARIETIES = { low: true, close: true, medium: true, wide: true, high: true } as const;
const MOODS: { readonly [K in DjMood]: true } = {
  energetic: true,
  relaxing: true,
  upbeat: true,
};

/** Mood chips in the order Adjust shows them. */
export const DJ_MOOD_FILTERS: readonly DjMood[] = ["energetic", "relaxing", "upbeat"];
/** Artist variety's steps as Adjust offers them, from its left end to its right one. */
export const DJ_VARIETIES: readonly DjVariety[] = ["low", "close", "medium", "wide", "high"];

/** The New music share a DJ session starts with, as `magicQueueShare` gives it. */
export const djNewMusicShare = (settings: DjSettings): number => settings.newMusic / 5;

/** The shared radio ranking's sliders for a DJ session: variety's genre rule and Popularity. */
export const djMixSliders = (settings: DjSettings): MixSliders => ({
  faithfulness: (DJ_VARIETIES.indexOf(settings.variety as DjVariety) + 1) as MixSliderStep,
  popularity: settings.popularity,
});

/**
 * A tap turns [mood] on, after the moods already on, or off, leaving the
 * others as they are. Any moods may be on together, opposites included.
 */
export const djToggleMood = (settings: DjSettings, mood: DjMood): DjSettings => ({
  ...settings,
  mood: toggledMood(settings.mood, mood),
});

/** [moods] with [mood] turned on after them, or off, as a tap on its pill does (`djToggleMood`). */
export const toggledMood = (moods: readonly DjMood[], mood: DjMood): readonly DjMood[] =>
  moods.includes(mood) ? moods.filter((each) => each !== mood) : [...moods, mood];

const isMood = (value: unknown): value is DjMood =>
  typeof value === "string" && Object.hasOwn(MOODS, value);

/** The moods a saved list ([listed]) names, each once in its first place; anything else is left out. */
export const savedMoodList = (listed: readonly unknown[]): readonly DjMood[] => [
  ...new Set(listed.filter(isMood)),
];

/**
 * The saved moods: `moods` when it's a list (`storedDjSettings`), else
 * `mood`, one mood as older builds saved it or a list.
 */
const savedMoods = (saved: Readonly<Record<string, unknown>>): readonly DjMood[] => {
  const moods = saved["moods"];
  const mood = saved["mood"];
  return savedMoodList(Array.isArray(moods) ? moods : Array.isArray(mood) ? mood : [mood]);
};

const oneOf = <T extends string>(
  value: unknown,
  choices: { readonly [K in T]: unknown },
  fallback: T,
): T => (typeof value === "string" && Object.hasOwn(choices, value) ? (value as T) : fallback);

/** Where the old Music discovery choices stand on New music. */
const OLD_DISCOVERY: Readonly<Record<string, DiscoverMixLevel>> = {
  familiar: 1,
  blend: 3,
  discover: 5,
};

/** Where the Trending and Lesser-known filters, saved by builds before the controls, put Popularity. */
const OLD_POPULARITY: Readonly<Record<string, MixSliderStep>> = {
  trending: 1,
  balanced: 3,
  lesserKnown: 5,
};

/** The closest old Music discovery choice to a New music step. */
const oldDiscovery = (step: DiscoverMixLevel): keyof typeof OLD_DISCOVERY =>
  step <= 2 ? "familiar" : step === 3 ? "blend" : "discover";

/** The closest legacy popularity filter to a Popularity step. */
const oldPopularity = (step: MixSliderStep): keyof typeof OLD_POPULARITY =>
  step <= 2 ? "trending" : step === 3 ? "balanced" : "lesserKnown";

/** A saved step: [value] when it's one, else what an older build's [old] key says, else [fallback]. */
const savedStep = (
  value: unknown,
  old: unknown,
  olds: Readonly<Record<string, MixSliderStep>>,
  fallback: MixSliderStep,
): MixSliderStep =>
  isSliderStep(value)
    ? value
    : typeof old === "string" && Object.hasOwn(olds, old)
      ? olds[old]!
      : fallback;

const savedDiscoverStep = (
  value: unknown,
  old: unknown,
  fallback: DiscoverMixLevel,
): DiscoverMixLevel =>
  value === 0 || value === 1 || value === 2 || value === 3 || value === 4 || value === 5
    ? value
    : typeof old === "string" && Object.hasOwn(OLD_DISCOVERY, old)
      ? OLD_DISCOVERY[old]!
      : fallback;

/**
 * DJ's choices as saved ([value], `JSON.parse` of them): the default for any
 * that isn't one. Old Music discovery and popularity filters
 * saved stand where they did on the 5-step controls.
 */
export const parseDjSettings = (value: unknown): DjSettings => {
  const saved = isRecord(value) ? value : {};
  return {
    variety: oneOf(saved["variety"], VARIETIES, DEFAULT_DJ_SETTINGS.variety),
    newMusic: savedDiscoverStep(
      saved["newMusic"],
      saved["discovery"],
      DEFAULT_DJ_SETTINGS.newMusic,
    ),
    faithfulness: savedStep(saved["faithfulness"], null, {}, DEFAULT_DJ_SETTINGS.faithfulness),
    popularity: isSliderStep(saved["popularity"])
      ? saved["popularity"]
      : savedStep(
          saved["popularityStep"],
          saved["popularity"],
          OLD_POPULARITY,
          DEFAULT_DJ_SETTINGS.popularity,
        ),
    mood: savedMoods(saved),
  };
};

/**
 * [settings] as they're saved, the JSON `parseDjSettings` reads. The legacy
 * `discovery` and `popularity` strings keep older builds' controls readable;
 * their new numeric values are saved as `newMusic` and `popularityStep`.
 * `mood` holds the first mood picked, or null, as an older build reads it
 * (one mood at most), and `moods` the whole list when there are several.
 */
export const storedDjSettingsRecord = (settings: DjSettings): Readonly<Record<string, unknown>> => {
  const {
    mood,
    newMusic,
    popularity,
    newReleases: _legacyNewReleases,
    ...rest
  } = settings as DjSettings & {
    readonly newReleases?: unknown;
  };
  return {
    ...rest,
    newMusic,
    discovery: oldDiscovery(newMusic),
    popularityStep: popularity,
    popularity: oldPopularity(popularity),
    mood: mood[0] ?? null,
    ...(mood.length > 1 ? { moods: mood } : {}),
  };
};

/** `storedDjSettingsRecord` as JSON. */
export const storedDjSettings = (settings: DjSettings): string =>
  JSON.stringify(storedDjSettingsRecord(settings));

/**
 * Whether any choice DJ's summary names is off its default: DJ's Adjust
 * button then carries a dot in the primary colour. Genre faithfulness, which
 * the summary leaves out, doesn't count.
 */
export const djSettingsChanged = (settings: DjSettings): boolean =>
  settings.variety !== DEFAULT_DJ_SETTINGS.variety ||
  settings.newMusic !== DEFAULT_DJ_SETTINGS.newMusic ||
  settings.popularity !== DEFAULT_MIX_SLIDERS.popularity ||
  settings.mood.length > 0;

/**
 * The line DJ's Adjust button is read by: the Artist variety step and
 * the New music level's name, then Popularity when it is off the middle, then the moods
 * that are on in the order they were picked ("Medium variety · Balanced ·
 * Deep cuts · Energetic + Relaxing").
 */
export const djSettingsSummary = (settings: DjSettings, strings: Catalogue = en): string =>
  [
    ...(settings.variety === DEFAULT_DJ_SETTINGS.variety
      ? []
      : [strings.dj.varietySteps[settings.variety]]),
    ...(settings.newMusic === DEFAULT_DJ_SETTINGS.newMusic
      ? []
      : [strings.discover.levels[settings.newMusic]]),
    ...(settings.popularity === DEFAULT_MIX_SLIDERS.popularity
      ? []
      : [strings.discover.popularitySteps[settings.popularity]]),
    ...(settings.mood.length === 0
      ? []
      : [settings.mood.map((mood) => strings.dj.moodNames[mood]).join(strings.dj.moodsJoiner)]),
  ].join(" · ") || strings.dj.defaultSettings;
