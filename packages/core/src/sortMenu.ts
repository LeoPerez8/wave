/**
 * The Sort menu every sortable list opens (docs/spec.md, "Sort menus"): one row per criterion,
 * its directions as short pills on the right, and a criterion offered one way (a playlist's
 * Custom, an artist's Popular) as a row of its own. How each sort reads, in the menu and on the
 * sort button, lives here too, so the two never disagree.
 */

import { catalogueOf, type AppLanguage } from "./localisation.ts";

/** What a Sort menu can order by: a song list's criteria and a playlist's own. */
export type SortMenuKey =
  | "title"
  | "artist"
  | "album"
  | "added"
  | "starred"
  | "popular"
  | "lastPlayed"
  | "custom"
  | "releaseDate"
  | "name"
  | "songCount"
  | "year";

/** A sort the menu offers: a criterion, and which way. */
export interface MenuSort {
  readonly key: SortMenuKey;
  readonly descending: boolean;
}

type Direction = "aToZ" | "zToA" | "oldestFirst" | "newestFirst";

const ALPHABETICAL = ["aToZ", "zToA"] as const;
const BY_DATE = ["oldestFirst", "newestFirst"] as const;

/** How each criterion's directions read: [ascending, descending]; null for one offered one way. */
const DIRECTIONS: Record<SortMenuKey, readonly [Direction, Direction] | null> = {
  title: ALPHABETICAL,
  artist: ALPHABETICAL,
  album: ALPHABETICAL,
  added: BY_DATE,
  starred: BY_DATE,
  // Favorites (A17): oldest play first leads, the favorites you stopped playing.
  lastPlayed: BY_DATE,
  releaseDate: BY_DATE,
  popular: null,
  custom: null,
  // Artists and Genres (#2388, #2659): by name, A to Z, or most songs first; Albums by name both ways.
  name: ALPHABETICAL,
  songCount: null,
  // Albums (#2659): the album's release year.
  year: BY_DATE,
};

const directionOf = (sort: MenuSort): Direction | null =>
  DIRECTIONS[sort.key]?.[sort.descending ? 1 : 0] ?? null;

const nameOf = (language: AppLanguage, key: SortMenuKey): string => {
  const text = catalogueOf(language);
  return key === "custom" ? text.playlists.sorts.custom : text.library.songSorts[key];
};

/**
 * How [sort] reads in full in [language]: on the sort button and to screen readers, e.g.
 * "Date added, newest first"; a criterion offered one way reads its name alone.
 */
export const sortLabelFor =
  (language: AppLanguage) =>
  (sort: MenuSort): string => {
    const text = catalogueOf(language).library;
    const name = nameOf(language, sort.key);
    const direction = directionOf(sort);
    return direction === null ? name : text.sortLabel(name, text.sortDirections[direction]);
  };

/** One choice on a Sort menu row. */
export interface SortMenuChoice<S> {
  /** The sort, as offered. */
  readonly sort: S;
  /** Its pill's short word ("A to Z", "Newest"); null when the row itself is the choice. */
  readonly pill: string | null;
  /** The full option screen readers read ("Date added, newest first"). */
  readonly label: string;
  /** The sort the list shows now. */
  readonly selected: boolean;
}

/** One criterion's row: its name, then its choices in the order offered. */
export interface SortMenuRow<S> {
  readonly key: SortMenuKey;
  readonly name: string;
  readonly choices: readonly SortMenuChoice<S>[];
}

/**
 * The Sort menu for [sorts] in [language], [current] selected: a row per criterion in the order
 * the criteria are first offered, each row's directions in the order offered (newest first
 * leads for Date added).
 */
export const sortMenuFor =
  (language: AppLanguage) =>
  <S extends MenuSort>(sorts: readonly S[], current: MenuSort): readonly SortMenuRow<S>[] => {
    const pills = catalogueOf(language).library.sortPills;
    const label = sortLabelFor(language);
    const rows = new Map<SortMenuKey, SortMenuChoice<S>[]>();
    for (const sort of sorts) {
      const direction = directionOf(sort);
      const choices = rows.get(sort.key) ?? [];
      choices.push({
        sort,
        pill: direction === null ? null : pills[direction],
        label: label(sort),
        selected: sort.key === current.key && sort.descending === current.descending,
      });
      rows.set(sort.key, choices);
    }
    return [...rows].map(([key, choices]) => ({ key, name: nameOf(language, key), choices }));
  };

/** How a Sort card lays out its rows that carry pills: all inline, all stacked, or not yet known. */
export type SortMenuLayout = "inline" | "stacked" | "pending";

/**
 * How a Sort card lays out its rows with pills (#2402), from how many lines each row's name takes
 * beside its pills (undefined until measured): every row inline while every name fits on one
 * line, else every row with its pills under its name, so no row splits apart from the others.
 * One name that doesn't fit decides it at once; otherwise the card waits for every name.
 */
export const sortMenuLayout = (nameLines: readonly (number | undefined)[]): SortMenuLayout =>
  nameLines.some((lines) => lines !== undefined && lines > 1)
    ? "stacked"
    : nameLines.includes(undefined)
      ? "pending"
      : "inline";
