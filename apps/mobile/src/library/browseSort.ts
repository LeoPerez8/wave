import type { AlbumRow, ArtistRow } from "@wave/client";
import type { MenuSort } from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import { useSyncExternalStore } from "react";

/** Prototype (design round 4): Library > Albums' order; the shipped one belongs in Core. */
export const ALBUM_SORTS: readonly MenuSort[] = [
  { key: "name", descending: false },
  { key: "name", descending: true },
  { key: "artist", descending: false },
  { key: "artist", descending: true },
  { key: "year", descending: true },
  { key: "year", descending: false },
  { key: "added", descending: true },
  { key: "added", descending: false },
];
export const ARTIST_SORTS: readonly MenuSort[] = [
  { key: "name", descending: false },
  { key: "songCount", descending: true },
];
const stores = {
  albums: makeExternalStore<MenuSort>(ALBUM_SORTS[0]!),
  artists: makeExternalStore<MenuSort>(ARTIST_SORTS[0]!),
};
export const setBrowseSort = (list: keyof typeof stores, sort: MenuSort): void =>
  stores[list].set(sort);
export const useBrowseSort = (list: keyof typeof stores): MenuSort =>
  useSyncExternalStore(stores[list].subscribe, stores[list].get);

export const orderAlbums = (albums: readonly AlbumRow[], sort: MenuSort): readonly AlbumRow[] => {
  const way = sort.descending ? -1 : 1;
  if (sort.key === "year")
    return [...albums].sort((a, b) =>
      a.year === null ? 1 : b.year === null ? -1 : way * (a.year - b.year),
    );
  if (sort.key === "artist")
    return [...albums].sort((a, b) => way * a.albumArtist.localeCompare(b.albumArtist));
  if (sort.key === "added") return [...albums].sort((a, b) => way * (a.id - b.id));
  return sort.descending ? [...albums].reverse() : albums;
};
export const orderArtists = (
  artists: readonly ArtistRow[],
  sort: MenuSort,
): readonly ArtistRow[] =>
  sort.key === "songCount" ? [...artists].sort((a, b) => b.trackCount - a.trackCount) : artists;
