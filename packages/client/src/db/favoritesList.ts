/**
 * Library › Favorites as the library database holds it: the starred songs (`stars.ts`), those
 * with a Library file as their file (`listFavorites`) and the rest as the song they stream
 * (`selectFavoritesWithoutFile`), in one list by star date (Core's `favoriteEntries`). Each
 * starred song is listed once. Kept free of Expo for the store tests.
 */
import { favoriteEntries, type FavoriteEntry } from "@wave/core";

import type { LibraryDatabase } from "./database.ts";
import { selectFavoritesWithoutFile } from "./favoritesWithoutFile.ts";
import { listFavorites, type FavoriteRow } from "./playHistory.ts";

/** Every starred song, newest star first. */
export const listFavoriteEntries = (db: LibraryDatabase): FavoriteEntry<FavoriteRow>[] =>
  favoriteEntries(listFavorites(db), selectFavoritesWithoutFile(db));
