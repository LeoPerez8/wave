import { readBrowseSort, writeBrowseSort, type BrowseList, type BrowseSort } from "@wave/core";

import { persistedSetting, type PersistedSetting } from "@/lib/persistedSetting";

const setting = (list: BrowseList, key: string): PersistedSetting<BrowseSort> =>
  persistedSetting<BrowseSort>({
    key,
    read: (stored) => readBrowseSort(list, stored),
    write: writeBrowseSort,
    equals: (a, b) => a.key === b.key && a.descending === b.descending,
  });

/** Library › Albums', Artists' (#2659) and Genres' (#2388) orders, each kept on this phone. */
const settings: Record<BrowseList, PersistedSetting<BrowseSort>> = {
  albums: setting("albums", "settings.albumSort"),
  artists: setting("artists", "settings.artistSort"),
  genres: setting("genres", "settings.genreSort"),
};

/** The order [list] shows (by name until changed); re-renders when it changes. */
export const useBrowseSort = (list: BrowseList): BrowseSort => settings[list].useValue();

/** Orders [list] by [sort] from now on, across restarts. */
export const setBrowseSort = (list: BrowseList, sort: BrowseSort): void => settings[list].set(sort);
