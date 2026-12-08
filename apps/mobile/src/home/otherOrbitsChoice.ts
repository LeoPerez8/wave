import {
  OTHER_ORBITS_SETTING,
  readOtherOrbitsChoice,
  sameOtherOrbitsChoice,
  storedOtherOrbitsChoice,
} from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

/**
 * The people Home's Other orbits shows, by account id in the owner's order
 * (`settings.otherOrbits`, spec #1965). Synced, so each phone of the account
 * shows the same carousels.
 */
export const otherOrbitsChoice = persistedSetting<readonly string[]>({
  key: OTHER_ORBITS_SETTING,
  synced: true,
  read: readOtherOrbitsChoice,
  write: storedOtherOrbitsChoice,
  equals: sameOtherOrbitsChoice,
});
