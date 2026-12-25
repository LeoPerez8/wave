import type { MadeForYouId, SmartRulesId } from "@wave/core";

import { router } from "@/lib/timingRouter";

/** The smart playlist [id]'s page, on the Library stack. */
const smartPlaylistHref = (id: MadeForYouId): string => `/library/smart/${encodeURIComponent(id)}`;

/** Opens the smart playlist [id]'s page. */
export const openSmartPlaylist = (id: MadeForYouId): void => {
  router.push(smartPlaylistHref(id));
};

/** Opens the rules editor of the editable smart playlist [id] (`app/smart-rules/[id].tsx`). */
export const openSmartRules = (id: SmartRulesId): void => {
  router.push(`/smart-rules/${encodeURIComponent(id)}`);
};
