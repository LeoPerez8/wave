import { useFocusEffect } from "expo-router";
import { useCallback } from "react";

import { keepRecentlyOpened, type LibraryQuery } from "./sharedQueries";

/** Keep an opened screen's query ready; a route preloaded for a possible tap has no read yet. */
export const useRecentScreenKeep = <A>(query: LibraryQuery<A>): void => {
  useFocusEffect(
    useCallback(() => {
      keepRecentlyOpened(query);
    }, [query]),
  );
};
