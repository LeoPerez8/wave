import { readFavoritesFilter, storedFavoritesFilter } from "@wave/core";
import { useMemo } from "react";

import { persistedSetting } from "@/lib/persistedSetting";

/** The screens with a Favorites pill. */
export type FavoritesFilterScreen = "albums" | "artists";

/** A screen's Favorites pill: whether it's on, and the tap that turns it over. */
export interface FavoritesFilter {
  readonly on: boolean;
  readonly toggle: () => void;
}

const pill = (screen: FavoritesFilterScreen) =>
  persistedSetting<boolean>({
    key: `library.favoritesFilter.${screen}`,
    read: readFavoritesFilter,
    write: storedFavoritesFilter,
  });

/**
 * Each screen's pill (Core's `readFavoritesFilter`), off until turned on.
 * Kept on this phone only: it never syncs with the Wave account.
 */
const pills = { albums: pill("albums"), artists: pill("artists") } as const;

/** [screen]'s Favorites pill; re-renders when it's turned over. */
export const useFavoritesFilter = (screen: FavoritesFilterScreen): FavoritesFilter => {
  const setting = pills[screen];
  const on = setting.useValue();
  return useMemo(() => ({ on, toggle: () => setting.set(!setting.get()) }), [on, setting]);
};

/** Turns [screen]'s Favorites pill on or off, as its tap does (the canvas's scenarios). */
export const setFavoritesFilter = (screen: FavoritesFilterScreen, on: boolean): void =>
  pills[screen].set(on);
