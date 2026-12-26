import { statsHabitsPage, type StatsHabitsPage } from "@wave/client/db/statsHabits";
import * as Effect from "effect/Effect";
import { useEffect } from "react";

import { LibraryStore } from "@/library/LibraryStore";
import { keepRecentlyOpened, libraryQuery, useLibraryQuery } from "@/library/sharedQueries";

/** Read when the page opens, never before. */
const query = libraryQuery<StatsHabitsPage | undefined>(
  "stats:habits",
  { plays: true, tracks: true },
  Effect.flatMap(LibraryStore, (store) => statsHabitsPage(store)),
);

/** Stats' Habits page, or undefined while it's first read. */
export const useStatsHabits = (): StatsHabitsPage | undefined => {
  useEffect(() => keepRecentlyOpened(query), []);
  return useLibraryQuery(query, undefined);
};
