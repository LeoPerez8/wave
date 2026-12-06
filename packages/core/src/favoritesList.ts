/**
 * Library › Favorites (docs/spec.md, Favorites): the Library's starred songs
 * and the favorites without a file (`favoritesWithoutFile.ts`) in one list,
 * most recently starred first until the owner sorts it otherwise. A favorite
 * without a file is listed as a playlist's YT Music entry is (a song to
 * stream, an unsearched song, or an unavailable one), so it shows, plays and
 * has its menu as one.
 */

import type { FavoriteWithoutFile } from "./favoritesWithoutFile.ts";
import { sortKey } from "./library.ts";
import type { StoredPlaylistSong } from "./playlistEntries.ts";
import { songSpineKeys, sortSongs, type SongSort, type SortableSong } from "./songSort.ts";

/** A starred Library song as the list sorts it: its track and when it was starred. */
export interface StarredSong extends SortableSong {
  readonly id: number;
  readonly starredAt: number;
}

/** A favorite without a file as the list holds it: its song, its id and when it was starred. */
export type FavoriteWithoutFileEntry = StoredPlaylistSong & {
  readonly favoriteId: string;
  readonly starredAt: number;
};

/** One of the Favorites list's songs: a Library song, or a favorite without a file. */
export type FavoriteEntry<L extends StarredSong = StarredSong> =
  { readonly source: "library"; readonly track: L } | FavoriteWithoutFileEntry;

const withoutFileEntry = ({
  id,
  song,
  addedAt,
}: FavoriteWithoutFile): FavoriteWithoutFileEntry => ({
  ...song,
  favoriteId: id,
  starredAt: addedAt,
});

/**
 * The Favorites list: [library]'s starred songs and the favorites without a
 * file [withoutFile], each given newest star first (as the store reads them),
 * merged most recently starred first; a Library song first on the same date.
 */
export const favoriteEntries = <L extends StarredSong>(
  library: readonly L[],
  withoutFile: readonly FavoriteWithoutFile[],
): FavoriteEntry<L>[] => {
  const entries: FavoriteEntry<L>[] = [];
  let next = 0;
  const takeWithoutFile = (starredAfter: number): void => {
    for (let favorite = withoutFile[next]; favorite !== undefined; favorite = withoutFile[next]) {
      if (favorite.addedAt <= starredAfter) return;
      entries.push(withoutFileEntry(favorite));
      next++;
    }
  };
  for (const track of library) {
    takeWithoutFile(track.starredAt);
    entries.push({ source: "library", track });
  }
  takeWithoutFile(Number.NEGATIVE_INFINITY);
  return entries;
};

/** The entry's key in the list: a Library song's track id, or a favorite without a file's id. */
export const favoriteEntryKey = (entry: FavoriteEntry<StarredSong>): string =>
  entry.source === "library" ? String(entry.track.id) : entry.favoriteId;

/** Below every Library album: a song without a file has none of the Library's. */
const NO_ALBUM = -1;

/**
 * What a favorite without a file sorts as: its title, first artist and
 * album as the Library files names (`sortKey`), and, having no file, its
 * star as when it was added.
 */
const sortableWithoutFile = (entry: FavoriteWithoutFileEntry): SortableSong => ({
  titleSort: sortKey(entry.song.title),
  artistSort: sortKey(entry.song.artists[0] ?? ""),
  albumSort: sortKey(entry.song.album ?? ""),
  albumId: NO_ALBUM,
  discNumber: null,
  trackNumber: null,
  addedAt: entry.starredAt,
  path: null,
  starredAt: entry.starredAt,
});

/** The sort fields of [entry]: a Library song's own, or what a favorite without a file sorts as. */
const sortable = <L extends StarredSong>(entry: FavoriteEntry<L>): SortableSong =>
  entry.source === "library" ? entry.track : sortableWithoutFile(entry);

/**
 * [entries] in [sort]'s order (Core's `sortSongs`), both kinds together. A
 * Library song sorts as its own row, uncopied: Favorites sorts on opening.
 */
export const sortFavoriteEntries = <L extends StarredSong>(
  entries: readonly FavoriteEntry<L>[],
  sort: SongSort,
): FavoriteEntry<L>[] => {
  const entryOf = new Map(entries.map((entry) => [sortable(entry), entry]));
  return sortSongs([...entryOf.keys()], sort).flatMap((song) => entryOf.get(song) ?? []);
};

/**
 * What each of [entries] (already in [sort]'s order) is filed under on the
 * A–Z spine (Core's `songSpineKeys`), both kinds alike; undefined when the
 * sort has no spine.
 */
export const favoriteSpineKeys = <L extends StarredSong>(
  entries: readonly FavoriteEntry<L>[],
  sort: SongSort,
): readonly string[] | undefined => songSpineKeys(entries.map(sortable), sort);
