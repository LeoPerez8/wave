/**
 * How Library › Genres can be ordered (#2388): by name, as it always was, or with the genres
 * holding the most songs first. Ties keep name order. Only the name order has an A–Z spine.
 */

import { compareStrings } from "./library.ts";
import { readStoredRecord } from "./storedJson.ts";

/** A genre as its list orders it. */
export interface SortableGenre {
  /** Its sort key (`sortKey` of its name). */
  readonly sort: string;
  readonly trackCount: number;
}

/** A Genres order: a criterion, and which way (Most songs is song count, descending). */
export interface GenreSort {
  readonly key: "name" | "songCount";
  readonly descending: boolean;
}

/** The orders Genres offers, its default first. */
export const GENRE_SORTS: readonly GenreSort[] = [
  { key: "name", descending: false },
  { key: "songCount", descending: true },
];

const DEFAULT_GENRE_SORT = GENRE_SORTS[0]!;

/** A fresh copy of [genres] in [sort]'s order. */
export const sortGenres = <G extends SortableGenre>(genres: readonly G[], sort: GenreSort): G[] => {
  const direction = sort.descending ? -1 : 1;
  const byName = (a: G, b: G) => compareStrings(a.sort, b.sort);
  // Descending reverses the criterion only: ties keep name order.
  const compare =
    sort.key === "name"
      ? (a: G, b: G) => direction * byName(a, b)
      : (a: G, b: G) => direction * (a.trackCount - b.trackCount) || byName(a, b);
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
  return [...genres].sort(compare);
};

/** Whether the list shows its A–Z spine in [sort]: only by name, where letters follow the rows. */
export const genreSortHasSpine = (sort: GenreSort): boolean => sort.key === "name";

/** How a Genres order is kept on this phone. */
export const writeGenreSort = (sort: GenreSort): string =>
  JSON.stringify({ key: sort.key, descending: sort.descending });

/** A Genres order kept by `writeGenreSort`; the name order when nothing offered was kept. */
export const readGenreSort = (saved: string | null): GenreSort => {
  const { key, descending } = readStoredRecord(saved);
  return (
    GENRE_SORTS.find((sort) => sort.key === key && sort.descending === descending) ??
    DEFAULT_GENRE_SORT
  );
};
