import type { Catalogue } from "@wave/core";

import { openStats } from "@/library/routes";

/** Loaded Stats and its placeholder offer the same navigation. */
export const statsTitleAction = (strings: Catalogue) => ({
  hint: strings.home.opensStats,
  onPress: openStats,
});
