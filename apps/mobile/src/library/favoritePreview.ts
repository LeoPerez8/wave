import type { FavoriteEntry, FavoritePlays } from "@wave/core";
import type { FavoriteRow } from "@wave/client";

type Entries = readonly FavoriteEntry<FavoriteRow>[] | undefined;

export const favoritePreview = (starred: Entries, plays: FavoritePlays | undefined) => ({
  starred,
  plays,
  latest: plays,
});
