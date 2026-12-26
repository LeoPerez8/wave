import * as Effect from "effect/Effect";
import { useEffect } from "react";

import { LibraryStore } from "@/library/LibraryStore";
import { keepRecentlyOpened, libraryQuery, useLibraryQuery } from "@/library/sharedQueries";

const firstPlayQuery = libraryQuery<number | null>(
  "stats:firstPlay",
  { plays: true },
  Effect.flatMap(LibraryStore, (store) => store.firstListedPlay),
);

/** When Wave's first own play ever began, read once Time listened opens; undefined while it is, null without one. */
export const useFirstListedPlay = (): number | null | undefined => {
  useEffect(() => keepRecentlyOpened(firstPlayQuery), []);
  return useLibraryQuery<number | null | undefined>(firstPlayQuery, undefined);
};
