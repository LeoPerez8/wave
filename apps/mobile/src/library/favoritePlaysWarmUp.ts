import type { SongSort } from "@wave/core";

/**
 * Favorites' Last played after an app start (#2406): with that sort saved, the play read runs
 * once as startup's background work (`readyScreens.ts`), so the store keeps its result
 * (`keptFavoritePlays`) before Favorites can be opened, and the first open draws the last known
 * order at once. With any other sort saved nothing is read. Returns the read, or null when
 * there is none; a read that fails leaves Favorites to read when opened.
 */
export const warmFavoritePlays = (
  saved: SongSort,
  read: () => Promise<unknown>,
): Promise<void> | null =>
  saved.key === "lastPlayed"
    ? read().then(
        () => {},
        () => {},
      )
    : null;
