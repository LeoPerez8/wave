/**
 * Browsing rules for the Library's lists and detail screens: the letter a row
 * is filed under on the A–Z spine, how long a genre's bar is, and which of an
 * artist's albums are their own.
 */

import { compareStrings } from "./library.ts";

/**
 * The spine letter for a Core sort key: `A`–`Z`, or `#` for names that start
 * with a digit, a symbol or a non-Latin letter.
 */
export const indexLetter = (sortKey: string): string => {
  const first = sortKey.charAt(0);
  return first >= "a" && first <= "z" ? first.toUpperCase() : "#";
};

/** One letter on the A–Z spine and the first row filed under it. */
export interface IndexEntry {
  readonly letter: string;
  readonly index: number;
}

/** The spine for a list ordered by sort key: each letter present, with its first row. */
export const alphabetIndex = (sortKeys: readonly string[]): readonly IndexEntry[] => {
  const entries: IndexEntry[] = [];
  const seen = new Set<string>();
  sortKeys.forEach((key, index) => {
    const letter = indexLetter(key);
    if (seen.has(letter)) return;
    seen.add(letter);
    entries.push({ letter, index });
  });
  return entries;
};

/**
 * The shortest bar Library › Genres draws for a genre with any song, as a
 * share of the largest genre's: a genre of one song in a Library of hundreds
 * still shows a mark.
 */
export const GENRE_BAR_FLOOR = 0.02;

/**
 * The scale of Library › Genres' bars: the largest genre's song count, read
 * from every genre in the Library so it holds while Find narrows the list.
 */
export const largestGenre = (genres: readonly { readonly trackCount: number }[]): number =>
  genres.reduce((largest, genre) => Math.max(largest, genre.trackCount), 0);

/**
 * A genre's bar as a share (0–1) of the row's width: its song count over the
 * [largest] genre's, at least `GENRE_BAR_FLOOR` when it has a song, and none
 * when it has none.
 */
export const genreBarShare = (trackCount: number, largest: number): number =>
  trackCount <= 0 || largest <= 0
    ? 0
    : Math.min(1, Math.max(GENRE_BAR_FLOOR, trackCount / largest));

/** What `artistAlbums` needs to know about an album. */
export interface ArtistAlbum {
  readonly albumArtistId: number;
  readonly year: number | null;
  readonly titleSort: string;
}

/** Newest first; undated albums after the dated ones; then by title. */
const compareByRelease = (a: ArtistAlbum, b: ArtistAlbum): number =>
  (b.year ?? Number.MIN_SAFE_INTEGER) - (a.year ?? Number.MIN_SAFE_INTEGER) ||
  compareStrings(a.titleSort, b.titleSort);

/**
 * Splits the albums an artist has tracks on (or is filed under) into their own
 * albums, filed under them as album artist, and the albums they appear on
 * (compilations, other artists' records). Both newest first.
 */
export const artistAlbums = <A extends ArtistAlbum>(
  artistId: number,
  albums: readonly A[],
): { readonly albums: readonly A[]; readonly appearsOn: readonly A[] } => {
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
  const sorted = [...albums].sort(compareByRelease);
  return {
    albums: sorted.filter((album) => album.albumArtistId === artistId),
    appearsOn: sorted.filter((album) => album.albumArtistId !== artistId),
  };
};
