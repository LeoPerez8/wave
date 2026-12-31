import type { Catalogue, StatsPeriod } from "@wave/core";

import { openStats } from "@/library/routes";

/** Loaded Stats opens on the week it shows; its placeholder, on Stats' own period. */
export const statsTitleAction = (strings: Catalogue, period?: StatsPeriod) => ({
  hint: strings.home.opensStats,
  onPress: () => openStats(period),
});
