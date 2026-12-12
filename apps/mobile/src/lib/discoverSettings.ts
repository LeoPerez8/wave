/**
 * Discover's settings card (docs/spec.md, "Editable Home"): one New music
 * level and one pair of Genre faithfulness and Popularity sliders for the
 * Magic Queue, Artist mixes and Genre mixes, and the Magic Queue's Mood, kept
 * on this phone (not synced). Keys of their own: the three sections' old values
 * (`home.discoverMixLevel`, `home.genreMixLevel`, `home.magicQueueLevel` and
 * their `…Sliders`) are left unread, so every value starts at its default.
 */
import {
  DISCOVER_LEVEL_SETTING,
  DISCOVER_SLIDERS_SETTING,
  MAGIC_QUEUE_MOODS_SETTING,
  magicSessionMoods,
  readDiscoverMixLevel,
  readMagicQueueMoods,
  storedMagicQueueMoods,
  readMixSliders,
  storedMixSliders,
  type DiscoverMixLevel,
  type DjMood,
  type MagicSession,
  type MixSliders,
} from "@wave/core";

import { persistedSetting } from "./persistedSetting";

/** How long a dragged slider waits before it's written: the last step wins. */
const SLIDERS_PERSIST_MS = 500;

/**
 * How much of what Discover plays is new (Core's `DISCOVER_MIX_LEVELS`): the
 * share of new songs each mix blends in (`blendDiscoverMix`), and the
 * YouTube Music share every Magic Queue starts at (`magicQueueShare`), from
 * Home or any long-press menu.
 */
export const discoverLevel = persistedSetting<DiscoverMixLevel>({
  key: DISCOVER_LEVEL_SETTING,
  read: readDiscoverMixLevel,
  write: String,
});

/**
 * Discover's Genre faithfulness and Popularity sliders (Core's
 * `rankRadioSongs`): how the engine ranks the mixes, and every Magic
 * Queue's YouTube Music candidates, read again for each batch.
 */
export const discoverSliders = persistedSetting<MixSliders>({
  key: DISCOVER_SLIDERS_SETTING,
  read: readMixSliders,
  write: storedMixSliders,
  equals: (a, b) => a.faithfulness === b.faithfulness && a.popularity === b.popularity,
  persistDelayMs: SLIDERS_PERSIST_MS,
});

/**
 * Magic Queue's Mood (#2088): DJ's moods for a Magic Queue DJ didn't start
 * (Core's `magicSessionMoods`), read again for each batch and stand-in. Kept
 * apart from DJ's own settings.
 */
export const magicQueueMoods = persistedSetting<readonly DjMood[]>({
  key: MAGIC_QUEUE_MOODS_SETTING,
  read: readMagicQueueMoods,
  write: storedMagicQueueMoods,
  equals: (a, b) => a.length === b.length && a.every((mood, at) => mood === b[at]),
});

/** The moods [session] goes by now (Core's `magicSessionMoods`): a DJ session's own, else Magic Queue's. */
export const magicSessionMoodsNow = (session: MagicSession) =>
  magicSessionMoods(session, magicQueueMoods.get());
