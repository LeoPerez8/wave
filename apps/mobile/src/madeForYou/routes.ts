import { libraryPagePath, type MadeForYouId, type SmartRulesId, type TakeOutId } from "@wave/core";

import { router } from "@/lib/timingRouter";

/** Opens the smart playlist [id]'s page. */
export const openSmartPlaylist = (id: MadeForYouId): void => {
  router.push(libraryPagePath("smart", id));
};

/** Opens the songs taken out of the smart playlist [id]: its Removed from This Playlist. */
export const openTakenOutSongs = (id: TakeOutId): void => {
  router.push(libraryPagePath("smart-taken-out", id));
};

/** Opens the rules editor of the editable smart playlist [id] (`app/smart-rules/[id].tsx`). */
export const openSmartRules = (id: SmartRulesId): void => {
  router.push(`/smart-rules/${encodeURIComponent(id)}`);
};

/**
 * Opens Settings › Version History, where updates are checked for and installed: See Updates on
 * a smart playlist whose rules come from a newer Wave.
 */
export const openUpdates = (): void => {
  router.push("/settings/version-history");
};
