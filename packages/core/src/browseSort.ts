/**
 * How the Library's Albums, Artists and Genres can be ordered: Artists and Genres by name or with
 * the most songs first (#2388, #2659), Albums by name, artist, year, date added or last played, each both ways
 * (#2659). Ties keep name order, and so do the albums without a year, last either way.
 */

import { compareStrings } from "./library.ts";
import type { IndexEntry } from "./browse.ts";
import { dateSpineEntries, spineEntries } from "./spine.ts";
import { readStoredRecord } from "./storedJson.ts";

/** The Library's lists with an order of their own. */
export type BrowseList = "albums" | "artists" | "genres";

/** One of those lists' orders: a criterion, and which way (Most songs is song count, descending). */
export interface BrowseSort {
  readonly key: "name" | "artist" | "year" | "added" | "lastPlayed" | "songCount";
  readonly descending: boolean;
}

const BY_NAME: BrowseSort = { key: "name", descending: false };
const NAME_SORTS: readonly BrowseSort[] = [BY_NAME, { key: "songCount", descending: true }];
const SORTS: Record<BrowseList, readonly BrowseSort[]> = {
  albums: [
    BY_NAME,
    { key: "name", descending: true },
    { key: "artist", descending: false },
    { key: "artist", descending: true },
    { key: "year", descending: true },
    { key: "year", descending: false },
    { key: "added", descending: true },
    { key: "added", descending: false },
    { key: "lastPlayed", descending: true },
    { key: "lastPlayed", descending: false },
  ],
  artists: NAME_SORTS,
  genres: NAME_SORTS,
};

/** The orders [list] offers, its default (by name) first. */
export const browseSortsFor = (list: BrowseList): readonly BrowseSort[] => SORTS[list];

/** An artist or a genre as its list orders it. */
export interface SortableName {
  /** Its sort key (`sortKey` of its name). */
  readonly sort: string;
  readonly trackCount: number;
}

/** An album as Albums orders it. */
export interface SortableAlbum {
  readonly id: number;
  readonly titleSort: string;
  /** The sort key of the artist it is filed under. */
  readonly artistSort: string;
  readonly year: number | null;
  /** When its newest song entered the Library (epoch ms), as Home's Recently added orders albums. */
  readonly addedAt: number;
}

/** When any of an album's songs last had a counted play (epoch ms), by album id. */
export type AlbumsLastPlayed = ReadonlyMap<number, number>;

const NEVER_PLAYED: AlbumsLastPlayed = new Map();

type Compare<A> = (a: A, b: A) => number;

/**
 * [items] in [compare]'s order: themselves when they already are, which one pass tells. The
 * Library reads its lists by name, so opening one in its default order sorts nothing.
 */
const inOrder = <A>(items: readonly A[], compare: Compare<A>): readonly A[] =>
  items.every((item, index) => index === 0 || compare(items[index - 1]!, item) <= 0)
    ? items
    : [...items].sort(compare);

const byName: Compare<SortableName> = (a, b) => compareStrings(a.sort, b.sort);

/** [items] (artists or genres) in [sort]'s order. Descending reverses the criterion, never the ties. */
export const sortNames = <A extends SortableName>(
  items: readonly A[],
  sort: BrowseSort,
): readonly A[] => {
  const direction = sort.descending ? -1 : 1;
  return inOrder(
    items,
    sort.key === "songCount"
      ? (a, b) => direction * (a.trackCount - b.trackCount) || byName(a, b)
      : (a, b) => direction * byName(a, b),
  );
};

/** Title, then artist, then id: the order the Library reads albums in. */
const byAlbumName: Compare<SortableAlbum> = (a, b) =>
  compareStrings(a.titleSort, b.titleSort) ||
  compareStrings(a.artistSort, b.artistSort) ||
  a.id - b.id;

/** [a] against [b], an album without one last either way. */
const knownFirst = (a: number | null, b: number | null, direction: number): number =>
  a === null || b === null ? Number(a === null) - Number(b === null) : direction * (a - b);

const albumCriterion = (sort: BrowseSort, lastPlayed: AlbumsLastPlayed): Compare<SortableAlbum> => {
  const direction = sort.descending ? -1 : 1;
  switch (sort.key) {
    case "artist":
      return (a, b) => direction * compareStrings(a.artistSort, b.artistSort);
    case "year":
      return (a, b) => knownFirst(a.year, b.year, direction);
    case "lastPlayed":
      return (a, b) =>
        knownFirst(lastPlayed.get(a.id) ?? null, lastPlayed.get(b.id) ?? null, direction);
    case "added":
      return (a, b) => direction * (a.addedAt - b.addedAt);
    default:
      return (a, b) => direction * compareStrings(a.titleSort, b.titleSort);
  }
};

/**
 * [albums] in [sort]'s order. Descending reverses the criterion, never the ties; albums without a
 * year come last either way, and so do those never played ([lastPlayed]).
 */
export const sortAlbums = <A extends SortableAlbum>(
  albums: readonly A[],
  sort: BrowseSort,
  lastPlayed: AlbumsLastPlayed = NEVER_PLAYED,
): readonly A[] => {
  const criterion = albumCriterion(sort, lastPlayed);
  return inOrder(albums, (a, b) => criterion(a, b) || byAlbumName(a, b));
};

/** Whether [sort] files its list under names, so the list has an A–Z spine. */
export const browseSortHasSpine = (sort: BrowseSort): boolean =>
  sort.key === "name" || sort.key === "artist";

/**
 * The spine of [albums] (already in [sort]'s order): letters by name or artist, years or months
 * by year or date added (`dateSpineEntries`).
 */
export const albumSpineEntries = (
  albums: readonly SortableAlbum[],
  sort: BrowseSort,
): readonly IndexEntry[] => {
  switch (sort.key) {
    case "year":
      return dateSpineEntries(albums.map((album) => (album.year ? String(album.year) : null)));
    case "added":
      return dateSpineEntries(albums.map((album) => album.addedAt));
    case "lastPlayed":
      return [];
    case "artist":
      return spineEntries(albums.map((album) => album.artistSort));
    default:
      return spineEntries(albums.map((album) => album.titleSort));
  }
};

/** How one of these orders is kept on this phone. */
export const writeBrowseSort = (sort: BrowseSort): string =>
  JSON.stringify({ key: sort.key, descending: sort.descending });

/** [list]'s order kept by `writeBrowseSort`; the name order when nothing it offers was kept. */
export const readBrowseSort = (list: BrowseList, saved: string | null): BrowseSort => {
  const { key, descending } = readStoredRecord(saved);
  return SORTS[list].find((sort) => sort.key === key && sort.descending === descending) ?? BY_NAME;
};
