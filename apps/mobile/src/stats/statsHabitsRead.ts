import { statsHabitsPage, statsHourSongs, type StatsHabitsPage } from "@wave/client/db/statsHabits";
import type { Ranked, StatsSong } from "@wave/client/db/statsQueries";
import * as Effect from "effect/Effect";
import { useEffect, useMemo } from "react";

import { useLastDefined, useLocalDay } from "@/home/useLocalDay";
import { LibraryStore } from "@/library/LibraryStore";
import { keepRecentlyOpened, libraryQuery, useLibraryQuery } from "@/library/sharedQueries";

/** Read when the page opens, never before; its year and its runs of days end today, so the [day] is in its key. */
const habitsQuery = (day: string) =>
  libraryQuery<StatsHabitsPage>(
    `stats:habits:${day}`,
    { plays: true, tracks: true },
    Effect.flatMap(LibraryStore, (store) => statsHabitsPage(store)),
  );

/** Stats' Habits page, or undefined while it's first read. */
export const useStatsHabits = (): StatsHabitsPage | undefined => {
  const { day } = useLocalDay();
  const query = useMemo(() => habitsQuery(day), [day]);
  useEffect(() => keepRecentlyOpened(query), [query]);
  return useLastDefined(useLibraryQuery<StatsHabitsPage | undefined>(query, undefined));
};

/**
 * The songs played most in the square [cell] of the map of hours, or undefined while they are first
 * read: only once it's tapped, and [wanted].
 */
export const useHourSongs = (
  cell: number,
  wanted: boolean,
): readonly Ranked<StatsSong>[] | undefined => {
  const { day } = useLocalDay();
  const query = useMemo(
    () =>
      libraryQuery<readonly Ranked<StatsSong>[]>(
        `stats:hour:${cell}:${day}`,
        { plays: true, tracks: true },
        Effect.flatMap(LibraryStore, (store) => statsHourSongs(store, cell)),
      ),
    [cell, day],
  );
  return useLibraryQuery<readonly Ranked<StatsSong>[] | undefined>(
    wanted ? query : null,
    undefined,
  );
};
