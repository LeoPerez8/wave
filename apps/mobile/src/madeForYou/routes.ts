import { libraryPagePath, type MadeForYouId } from "@wave/core";

import { router } from "@/lib/timingRouter";

/** Opens the smart playlist [id]'s page. */
export const openSmartPlaylist = (id: MadeForYouId): void => {
  router.push(libraryPagePath("smart", id));
};
