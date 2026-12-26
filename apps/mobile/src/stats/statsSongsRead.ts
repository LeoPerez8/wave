import { statsSongsPage, type StatsSongsPage } from "@wave/client/db/statsSongs";
import * as Effect from "effect/Effect";
import { useEffect, useMemo } from "react";

import { useLastDefined, useLocalDay } from "@/home/useLocalDay";
import { LibraryStore } from "@/library/LibraryStore";
import { keepRecentlyOpened, libraryQuery, useLibraryQuery } from "@/library/sharedQueries";

/** Read once its card on Stats or the page shows; its 12 months end at each read, today's at the latest. */
const songListsQuery = (day: string) =>
  libraryQuery<StatsSongsPage>(
    `stats:songLists:${day}`,
    { plays: true, tracks: true },
    Effect.flatMap(LibraryStore, (store) => statsSongsPage(store)),
  );

/** The lists of Stats' Songs page, or undefined while they're first read. */
export const useStatsSongs = (): StatsSongsPage | undefined => {
  const { day } = useLocalDay();
  const query = useMemo(() => songListsQuery(day), [day]);
  useEffect(() => keepRecentlyOpened(query), [query]);
  return useLastDefined(useLibraryQuery<StatsSongsPage | undefined>(query, undefined));
};
