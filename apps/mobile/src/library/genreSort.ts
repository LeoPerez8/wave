import { readGenreSort, writeGenreSort, type GenreSort } from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

/** Library › Genres' order, kept on this phone (#2388). */
const setting = persistedSetting<GenreSort>({
  key: "settings.genreSort",
  read: readGenreSort,
  write: writeGenreSort,
  equals: (a, b) => a.key === b.key && a.descending === b.descending,
});

/** The order Genres shows (by name until changed); re-renders when it changes. */
export const useGenreSort = (): GenreSort => setting.useValue();

/** Orders Genres by [sort] from now on, across restarts. */
export const setGenreSort = (sort: GenreSort): void => setting.set(sort);
