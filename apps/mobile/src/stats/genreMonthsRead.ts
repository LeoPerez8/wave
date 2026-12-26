import { statsGenreMonths, type AppLanguage, type StatsGenreMonths } from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useMemo } from "react";

import { useLastDefined, useLocalDay } from "@/home/useLocalDay";
import { LibraryStore } from "@/library/LibraryStore";
import { keepRecentlyOpened, libraryQuery, useLibraryQuery } from "@/library/sharedQueries";
import { useLocalisation } from "@/localisation/localisation";
import { lyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";

/** The last 12 months, this one last: the local [day] in its key moves them on. */
const genreMonthsQuery = (language: AppLanguage, day: string) =>
  libraryQuery<StatsGenreMonths | null>(
    `stats:genreMonths:${language}:${day}`,
    { plays: true, tracks: true },
    Effect.gen(function* () {
      const store = yield* LibraryStore;
      const { months, genres, spans } = yield* store.genreMonthsHistory(
        Date.now(),
        lyricsAndGenreLookupsEnabled(),
      );
      return statsGenreMonths(months, genres, spans, language);
    }),
  );

/** Genres in 12 months: undefined while first read, only once its page opens, and null with too little to say. */
export const useGenreMonths = (): StatsGenreMonths | null | undefined => {
  const { language } = useLocalisation();
  const { day } = useLocalDay();
  const query = useMemo(() => genreMonthsQuery(language, day), [language, day]);
  useEffect(() => keepRecentlyOpened(query), [query]);
  return useLastDefined(useLibraryQuery<StatsGenreMonths | null | undefined>(query, undefined));
};
