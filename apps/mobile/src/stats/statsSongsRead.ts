import { statsSongsPage, type StatsSongsPage } from "@wave/client/db/statsSongs";
import * as Effect from "effect/Effect";
import { useEffect } from "react";

import { LibraryStore } from "@/library/LibraryStore";
import { keepRecentlyOpened, libraryQuery, useLibraryQuery } from "@/library/sharedQueries";

/** Read when the page opens, never before; its 12 months end at each read. */
const query = libraryQuery<StatsSongsPage | undefined>(
  "stats:songLists",
  { plays: true, tracks: true },
  Effect.flatMap(LibraryStore, (store) => statsSongsPage(store)),
);

/** The lists of Stats' Songs page, or undefined while they're first read. */
export const useStatsSongs = (): StatsSongsPage | undefined => {
  useEffect(() => keepRecentlyOpened(query), []);
  return useLibraryQuery(query, undefined);
};
