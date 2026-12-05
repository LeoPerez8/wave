import { readPageGradient, storedPageGradient, type PageGradientMode } from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

/**
 * Colour at the Top of Pages (Settings › Appearance), off unless the owner
 * picked Cover or Primary colour: a subtle tint fades into the ground at the
 * top of every page (Core's `PAGE_TOP_FADE`), from the page's cover or the
 * playing song's, or from the theme's primary colour on pages without a cover.
 * Synced with the Wave account.
 */
const pageGradient = persistedSetting<PageGradientMode>({
  key: "settings.pageGradient",
  synced: true,
  read: readPageGradient,
  write: storedPageGradient,
});

export const setPageGradient = pageGradient.set;

/** Where pages take the tint at their top from, or "off"; re-renders open pages when it changes. */
export const usePageGradient = pageGradient.useValue;
