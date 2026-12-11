/**
 * The Favorites pill on Library › Albums and Library › Artists (docs/spec.md,
 * Find in Playlist): it leaves only the albums and artists with a favorite
 * song in the Library.
 */

/** A favorite as the filter reads it: a Library song's album and credited artists, or a favorite without a file. */
export type FavoriteCredits =
  | {
      readonly source: "library";
      readonly track: { readonly albumId: number; readonly artistIds: readonly number[] };
    }
  | { readonly source: "stream" | "unsearched" | "unavailable" };

/** A Library album as the filter reads it: its id and its album artists. */
export interface AlbumCredits {
  readonly id: number;
  readonly albumArtistIds: readonly number[];
}

/** The albums and artists with a favorite song in the Library. */
export interface FavoriteOwners {
  readonly albumIds: ReadonlySet<number>;
  readonly artistIds: ReadonlySet<number>;
}

/**
 * The albums and artists with a favorite among [favorites]: each favorite's
 * album, the artists credited on it (featured ones too) and its album's album
 * artists ([albums]). A favorite without a file adds nothing, so the filter
 * never brings a row the screen doesn't already list.
 */
export const favoriteOwners = (
  favorites: readonly FavoriteCredits[],
  albums: readonly AlbumCredits[],
): FavoriteOwners => {
  const albumIds = new Set<number>();
  const artistIds = new Set<number>();
  for (const favorite of favorites) {
    if (favorite.source !== "library") continue;
    albumIds.add(favorite.track.albumId);
    for (const id of favorite.track.artistIds) artistIds.add(id);
  }
  for (const album of albums)
    if (albumIds.has(album.id)) for (const id of album.albumArtistIds) artistIds.add(id);
  return { albumIds, artistIds };
};

/**
 * What a screen lists with its pill: the [items] whose id is in [owners]
 * (`favoriteOwners`), in their order; [items] whole while [owners] is null
 * (the pill off, or the favorites not read yet).
 */
export const narrowToFavorites = <A extends { readonly id: number }>(
  items: readonly A[],
  owners: ReadonlySet<number> | null,
): readonly A[] => (owners === null ? items : items.filter((item) => owners.has(item.id)));

/** Whether a screen's pill is on, from what the key-value store holds (null: nothing, off). */
export const readFavoritesFilter = (stored: string | null): boolean => stored === "on";

/** What to store for a screen's pill: nothing when off. */
export const storedFavoritesFilter = (on: boolean): string | null => (on ? "on" : null);
