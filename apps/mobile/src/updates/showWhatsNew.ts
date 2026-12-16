import { SHOW_WHATS_NEW_SETTING, readShowWhatsNew, storedShowWhatsNew } from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

/**
 * Show What's New (Settings › Version History): on unless turned off. Synced, so the choice holds on
 * every phone of the Wave account. Off, an update's version counts as seen without the card.
 */
const showWhatsNew = persistedSetting<boolean>({
  key: SHOW_WHATS_NEW_SETTING,
  synced: true,
  read: readShowWhatsNew,
  write: storedShowWhatsNew,
});

export const showWhatsNewOn = showWhatsNew.get;
export const setShowWhatsNew = showWhatsNew.set;
export const useShowWhatsNew = showWhatsNew.useValue;
