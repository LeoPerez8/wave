import { onLocalDay } from "@/lib/localDay";

import { keepLibraryQuery, type LibraryQuery } from "./sharedQueries";

/**
 * Keeps [queries]' ready in memory (`keepLibraryQuery`), one per turn [later] gives. When the
 * local day changes it asks for them again: those of the new day are kept, and then the ones no
 * longer asked for let go. Returns how to let them all go.
 */
export const keepForDay = (
  queries: () => readonly LibraryQuery<unknown>[],
  later: (run: () => void) => void,
): (() => void) => {
  const kept = new Map<string, () => void>();
  let round = 0;
  const update = (): void => {
    const own = ++round;
    const wanted = new Map(queries().map((query) => [query.key, query]));
    const missing = [...wanted.values()].filter(({ key }) => !kept.has(key));
    const next = (): void => {
      if (own !== round) return;
      const query = missing.shift();
      if (query !== undefined) {
        kept.set(query.key, keepLibraryQuery(query));
        later(next);
        return;
      }
      for (const [key, release] of kept)
        if (!wanted.has(key)) {
          kept.delete(key);
          release();
        }
    };
    later(next);
  };
  const stopFollowing = onLocalDay(Date.now(), update);
  update();
  return () => {
    round++;
    stopFollowing();
    for (const release of kept.values()) release();
    kept.clear();
  };
};
