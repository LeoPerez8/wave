/**
 * DJ's ranking choices (docs/spec.md, DJ): how far a DJ session strays from
 * the picked artists, the Magic Queue's three controls (New music, Genre
 * faithfulness, Popularity) and its filters. They are DJ's own: a session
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

/** Artist variety: how far a batch may stray from the selected artists. */
export type DjVariety = "low" | "medium" | "high";

/** A sound profile; a session with none leaves the radio order alone. */
export type DjMood = "energetic" | "relaxing" | "upbeat";

/** The choices a DJ session ranks with. */
export interface DjSettings {
  readonly variety: DjVariety;
  /** New music, on Discover's scale: level n starts a session with n fifths new. */
  readonly newMusic: MixSliderStep;
  /** Genre faithfulness, as the shared radio ranking takes it. */
  readonly faithfulness: MixSliderStep;
  /** Popularity, from hits (1) to deep cuts (5). */
  readonly popularity: MixSliderStep;
  /**
   * Whether songs on a recent release are favoured: one whose year is the
   * current or the previous one (`djNewReleasesRanked`; saved artist pages
   * give a year and no date).
   */
  readonly newReleases: boolean;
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
  newReleases: false,
  mood: [],
};

const VARIETIES: { readonly [K in DjVariety]: true } = { low: true, medium: true, high: true };
const MOODS: { readonly [K in DjMood]: true } = {
  energetic: true,
  relaxing: true,
  upbeat: true,
};

/** Mood chips in the order Adjust shows them. */
export const DJ_MOOD_FILTERS: readonly DjMood[] = ["energetic", "relaxing", "upbeat"];

/** Artist variety's steps as Adjust offers them, from its left end to its right one. */
export const DJ_VARIETIES: readonly DjVariety[] = ["low", "medium", "high"];

/** The New music share a DJ session starts at, as `magicQueueShare` gives it; signals then move it. */
export const djNewMusicShare = (settings: DjSettings): number => settings.newMusic / 5;

/** The shared radio ranking's sliders for a DJ session: its own Genre faithfulness and Popularity. */
export const djMixSliders = (settings: DjSettings): MixSliders => ({
  faithfulness: settings.faithfulness,
  popularity: settings.popularity,
});

/** A filter of Adjust: a chip that is on or off. */
export type DjFilter = "newReleases";

/** Adjust's filters, in the order their chips stand. */
export const DJ_FILTERS: readonly DjFilter[] = ["newReleases"];

/** Whether [filter] is on in [settings]. */
export const djFilterOn = (settings: DjSettings, _filter: DjFilter): boolean =>
  settings.newReleases;

/** [settings] after a tap on [filter]'s chip: it turns on and off by itself. */
export const djToggleFilter = (settings: DjSettings, _filter: DjFilter): DjSettings => ({
  ...settings,
  newReleases: !settings.newReleases,
});

/**
 * A tap turns [mood] on, after the moods already on, or off, leaving the
 * others as they are. Any moods may be on together, opposites included.
 */
export const djToggleMood = (settings: DjSettings, mood: DjMood): DjSettings => ({
  ...settings,
  mood: settings.mood.includes(mood)
    ? settings.mood.filter((each) => each !== mood)
    : [...settings.mood, mood],
});

const isMood = (value: unknown): value is DjMood =>
  typeof value === "string" && Object.hasOwn(MOODS, value);

/**
 * The saved moods: `moods` when it's a list (`storedDjSettings`), else
 * `mood`, one mood as older builds saved it or a list.
 */
const savedMoods = (saved: Readonly<Record<string, unknown>>): readonly DjMood[] => {
  const moods = saved["moods"];
  const mood = saved["mood"];
  const listed = Array.isArray(moods) ? moods : Array.isArray(mood) ? mood : [mood];
  return [...new Set(listed.filter(isMood))];
};

const oneOf = <T extends string>(
  value: unknown,
  choices: { readonly [K in T]: unknown },
  fallback: T,
): T => (typeof value === "string" && Object.hasOwn(choices, value) ? (value as T) : fallback);

/** Where Music discovery's steps, saved by builds before the controls, stand on New music. */
const OLD_DISCOVERY: Readonly<Record<string, MixSliderStep>> = {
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

/** The closest legacy Music discovery choice to a New music step. */
const oldDiscovery = (step: MixSliderStep): keyof typeof OLD_DISCOVERY =>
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

/**
 * DJ's choices as saved ([value], `JSON.parse` of them): the default for any
 * that isn't one. Music discovery and the popularity filters an older build
 * saved stand where they did on the 5-step controls.
 */
export const parseDjSettings = (value: unknown): DjSettings => {
  const saved = isRecord(value) ? value : {};
  return {
    variety: oneOf(saved["variety"], VARIETIES, DEFAULT_DJ_SETTINGS.variety),
    newMusic: savedStep(
      saved["newMusic"],
      saved["discovery"],
      OLD_DISCOVERY,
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
    newReleases: saved["newReleases"] === true,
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
  const { mood, newMusic, popularity, ...rest } = settings;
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
 * The line DJ's bottom bar sums Adjust up in: the Artist variety step and
 * the New music level's name, then Genre faithfulness and Popularity when
 * they're off the middle, then New releases when it's on, then the moods
 * that are on in the order they were picked ("Medium variety · Balanced ·
 * Deep cuts · Energetic + Relaxing").
 */
export const djSettingsSummary = (settings: DjSettings, strings: Catalogue = en): string =>
  [
    strings.dj.varietySummary[settings.variety],
    strings.discover.levels[settings.newMusic],
    ...(settings.faithfulness === DEFAULT_MIX_SLIDERS.faithfulness
      ? []
      : [strings.discover.faithfulnessSteps[settings.faithfulness]]),
    ...(settings.popularity === DEFAULT_MIX_SLIDERS.popularity
      ? []
      : [strings.discover.popularitySteps[settings.popularity]]),
    ...DJ_FILTERS.filter((filter) => djFilterOn(settings, filter)).map(
      (filter) => strings.dj.filterNames[filter],
    ),
    ...(settings.mood.length === 0
      ? []
      : [settings.mood.map((mood) => strings.dj.moodNames[mood]).join(strings.dj.moodsJoiner)]),
  ].join(" · ");
