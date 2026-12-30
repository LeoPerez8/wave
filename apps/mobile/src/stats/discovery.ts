import { songRows } from "@wave/client/db/statsQueries";
import type { Ranked, StatsSong } from "./Stats";
import type { DiscoveredArtist } from "@wave/client/db/discovery";
import { discovery, statsWindow, type Discovery } from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useMemo } from "react";

import { useLastDefined, useLocalDay } from "@/home/useLocalDay";
import { LibraryStore } from "@/library/LibraryStore";
import { keepRecentlyOpened, libraryQuery, useLibraryQuery } from "@/library/sharedQueries";

/** The last 30 days, ending when read; the local [day] in its key keeps a day-old read off the page. */
type Page = Discovery<DiscoveredArtist> & { songs: readonly Ranked<StatsSong>[] };
const discoveryQuery = (day: string) =>
  libraryQuery(
    `stats:discovery:${day}`,
    { plays: true, tracks: true },
    Effect.gen(function* () {
      const store = yield* LibraryStore;
      const window = statsWindow("month", Date.now());
      const plays = yield* store.discoveryPlays(window);
      const fresh = plays.songs
        .filter(
          (s): s is typeof s & { songId: number; latest: number } =>
            s.firstHeard >= (window.from ?? 0) && "songId" in s && "latest" in s,
        )
        .sort((a, b) => b.countedPlays - a.countedPlays || b.latest - a.latest);
      const shown = yield* store.shownSongs(fresh.map((s) => s.songId));
      const row = yield* songRows(store, [...shown.values()]);
      const songs = fresh.flatMap(({ songId, countedPlays }) => {
        const ref = shown.get(songId);
        const item = ref && row(ref);
        return item ? [{ item, countedPlays }] : [];
      });
      return { ...discovery(plays, window), songs };
    }),
  );

/** What the Discovery page shows, or undefined while first read: only once the page opens. */
export const useDiscovery = (): Page | undefined => {
  const { day } = useLocalDay();
  const query = useMemo(() => discoveryQuery(day), [day]);
  useEffect(() => keepRecentlyOpened(query), [query]);
  return useLastDefined(useLibraryQuery<Page | undefined>(query, undefined));
};
