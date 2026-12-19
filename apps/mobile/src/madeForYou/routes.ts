import type { MadeForYouId } from "@wave/core";

import { router } from "@/lib/timingRouter";

/** The smart playlist [id]'s page, on the Library stack. */
export const smartPlaylistHref = (id: MadeForYouId): string =>
  `/library/smart/${encodeURIComponent(id)}`;

/** Opens the smart playlist [id]'s page. */
export const openSmartPlaylist = (id: MadeForYouId): void => {
  router.push(smartPlaylistHref(id));
};
