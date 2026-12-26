import type { DiscoveredArtist } from "@wave/client/db/discovery";
import { discovery, statsWindow, type Discovery } from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect } from "react";

import { LibraryStore } from "@/library/LibraryStore";
import { keepRecentlyOpened, libraryQuery, useLibraryQuery } from "@/library/sharedQueries";

/** The last 30 days, ending when read. */
const discoveryQuery = libraryQuery(
  "stats:discovery",
  { plays: true, tracks: true },
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const window = statsWindow("month", Date.now());
    return discovery(yield* store.discoveryPlays(window), window);
  }),
);

/** What the Discovery page shows, or undefined while first read: only once the page opens. */
export const useDiscovery = (): Discovery<DiscoveredArtist> | undefined => {
  useEffect(() => keepRecentlyOpened(discoveryQuery), []);
  return useLibraryQuery<Discovery<DiscoveredArtist> | undefined>(discoveryQuery, undefined);
};
