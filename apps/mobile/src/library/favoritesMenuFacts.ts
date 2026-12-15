import { useEffect, useState } from "react";

import { onLibraryChange } from "@/library/libraryChanges";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";

/** What the Favorites Library entry's menu opens from. */
export interface FavoritesMenuFacts {
  /** Something starred lacks its file (Core's `favoritesDownloadable`). */
  readonly downloadable: boolean;
}

const readFacts = () =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  appRuntime.runPromise(LibraryStore.use((store) => store.favoritesMenuFacts));

/**
 * The Favorites Library entry's menu facts, read once and again when favorites or songs change
 * (one read, never one per hold): its native menu plans its download entries from them (#2251).
 * Undefined until read, or while not [active].
 */
export const useFavoritesMenuFacts = (active = true): FavoritesMenuFacts | undefined => {
  const [facts, setFacts] = useState<FavoritesMenuFacts>();
  useEffect(() => {
    if (!active) return;
    let live = true;
    const read = () =>
      void readFacts().then(
        (next) => live && setFacts(next),
        () => {},
      );
    read();
    const stop = onLibraryChange(({ kind }) => {
      if (kind === "favorites" || kind === "tracks") read();
    });
    return () => {
      live = false;
      stop();
    };
  }, [active]);
  return active ? facts : undefined;
};
