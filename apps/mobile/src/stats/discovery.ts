import type { DiscoveredArtist } from "@wave/client/db/discovery";
import { discovery, statsWindow, type Discovery } from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useMemo } from "react";

import { useLastDefined, useLocalDay } from "@/home/useLocalDay";
import { LibraryStore } from "@/library/LibraryStore";
import { keepRecentlyOpened, libraryQuery, useLibraryQuery } from "@/library/sharedQueries";

/** The last 30 days, ending when read; the local [day] in its key keeps a day-old read off the page. */
const discoveryQuery = (day: string) =>
  libraryQuery(
    `stats:discovery:${day}`,
    { plays: true, tracks: true },
    Effect.gen(function* () {
      const store = yield* LibraryStore;
      const window = statsWindow("month", Date.now());
      return discovery(yield* store.discoveryPlays(window), window);
    }),
  );

/** What the Discovery page shows, or undefined while first read: only once the page opens. */
export const useDiscovery = (): Discovery<DiscoveredArtist> | undefined => {
  const { day } = useLocalDay();
  const query = useMemo(() => discoveryQuery(day), [day]);
  useEffect(() => keepRecentlyOpened(query), [query]);
  return useLastDefined(useLibraryQuery<Discovery<DiscoveredArtist> | undefined>(query, undefined));
};
