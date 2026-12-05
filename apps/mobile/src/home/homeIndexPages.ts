import type { HomeSectionId } from "@wave/core";

import { router } from "@/lib/timingRouter";
import { openStats, openStatsSeeAll } from "@/library/routes";

/**
 * The full page each entry row of Home's index opens (Core's `homeSectionForm`),
 * by section. A section that becomes an index row adds its page here.
 */
export const HOME_INDEX_PAGES: Partial<Record<HomeSectionId, () => void>> = {
  "recently-added": () => router.push("/home/recently-added"),
  "most-played": () => router.push("/home/most-played"),
  // Home reads only the top of the all-time rankings; their See all holds the whole ranking.
  "most-played-albums": () => openStatsSeeAll("albums", "all"),
  "most-played-artists": () => openStatsSeeAll("artists", "all"),
  favorites: () => router.push("/library/favorites"),
  stats: openStats,
  "in-your-orbit": () => router.push("/home/in-your-orbit"),
  "from-your-library": () => router.push("/home/from-your-library"),
  "community-playlists": () => router.push("/home/community-playlists"),
};
