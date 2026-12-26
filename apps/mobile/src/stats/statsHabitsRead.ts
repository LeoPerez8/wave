import { statsHabits, type StatsHabits } from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect } from "react";

import { LibraryStore } from "@/library/LibraryStore";
import { keepRecentlyOpened, libraryQuery, useLibraryQuery } from "@/library/sharedQueries";

/** Read when the page opens, never before. */
const query = libraryQuery<StatsHabits | undefined>(
  "stats:habits",
  { plays: true, tracks: true },
  Effect.flatMap(LibraryStore, (store) =>
    Effect.map(store.statsHabitsInput(Date.now()), statsHabits),
  ),
);

/** Stats' Habits page, or undefined while it's first read. */
export const useStatsHabits = (): StatsHabits | undefined => {
  useEffect(() => keepRecentlyOpened(query), []);
  return useLibraryQuery(query, undefined);
};
