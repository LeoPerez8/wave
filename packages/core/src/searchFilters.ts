/**
 * Search's filter pills (#1812, #1815): a carousel of Songs, Covers & remixes, Albums, Artists and
 * Lyrics under the field. With none on, Search shows its top result and sections, with YouTube
 * Music's covers & remixes hidden; with some on, one section per pill, in the carousel's order.
 */

import { askedVersions } from "./songVersion.ts";
import { queryNamesTitle, splitCoversAndRemixes, type NamedSong } from "./titleArtistQuery.ts";

/** One of Search's filter pills. */
export type SearchFilter = "songs" | "coversAndRemixes" | "albums" | "artists" | "lyrics";

/** The pills in the carousel's order, which is also their sections' order. There's no "All". */
export const SEARCH_FILTERS: readonly SearchFilter[] = [
  "songs",
  "coversAndRemixes",
  "albums",
  "artists",
  "lyrics",
];

/** How many results the query has for each pill's section. */
export type SearchFilterCounts = Readonly<Record<SearchFilter, number>>;

/** The pills on after tapping [filter]: an off pill turns on, an on pill off; in carousel order. */
export const toggleSearchFilter = (
  on: readonly SearchFilter[],
  filter: SearchFilter,
): SearchFilter[] =>
  SEARCH_FILTERS.filter((each) => (each === filter ? !on.includes(each) : on.includes(each)));

/**
 * The pills the carousel shows, in its order: those with results for the query, and those [on]
 * even with none, so a pill on can always be turned off.
 */
export const searchFilterPills = (
  counts: SearchFilterCounts,
  on: readonly SearchFilter[] = [],
): SearchFilter[] => SEARCH_FILTERS.filter((each) => counts[each] > 0 || on.includes(each));

/**
 * The sections Search shows for the pills [on]: one per pill on that has results, in the
 * carousel's order, each its full list and with no top result. Empty: Search as without filters.
 * A pill on with no results stays on and gives no section until a query finds some.
 */
export const searchFilterSections = (
  on: readonly SearchFilter[],
  counts: SearchFilterCounts,
): SearchFilter[] => SEARCH_FILTERS.filter((each) => counts[each] > 0 && on.includes(each));

/** What Search's Songs section and its Covers & remixes section list, each in the order given. */
export interface SearchSongParts<S> {
  /** Originals, the Library's songs, and the versions that show without the pill. */
  readonly songs: readonly S[];
  /** Every cover and remix, the Library's too. */
  readonly coversAndRemixes: readonly S[];
}

/**
 * Search's song results [songs] parted for Songs and **Covers & remixes** (#1812 items 6–7, as
 * `splitCoversAndRemixes` decides). Songs lists the original tracks; a cover or remix shows there
 * too when it is the Library's ([saved]: the user saved it), when the query asks for a version
 * of it ("skyfall slowed", `askedVersions`), or when no original is found for the query: none
 * of the songs it names by their title is an original, or there's no original at all. Covers &
 * remixes lists every version, the Library's too.
 */
export const searchSongParts = <S>(
  query: string,
  songs: readonly S[],
  { describe, saved }: { describe: (song: S) => NamedSong; saved: (song: S) => boolean },
): SearchSongParts<S> => {
  const { originals, coversAndRemixes } = splitCoversAndRemixes(query, songs, describe);
  const named = (song: S): boolean => queryNamesTitle(query, describe(song));
  const noOriginal =
    originals.length === 0 || (!originals.some(named) && coversAndRemixes.some(named));
  const versions = new Set(coversAndRemixes);
  const shown = songs.filter(
    (song) =>
      !versions.has(song) ||
      noOriginal ||
      saved(song) ||
      askedVersions(query, describe(song)).size > 0,
  );
  return { songs: shown, coversAndRemixes };
};
