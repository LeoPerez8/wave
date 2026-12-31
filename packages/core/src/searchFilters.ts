/**
 * Search's filter pills (#1812, #1815): a carousel of Songs, Covers & remixes, Albums, Artists and
 * Lyrics under the field. With none on, Search shows its top result and sections, with YouTube
 * Music's covers & remixes hidden; with some on, one section per pill, the last one tapped first.
 */

import { askedVersions } from "./songVersion.ts";
import { queryNamesTitle, splitCoversAndRemixes, type NamedSong } from "./titleArtistQuery.ts";

/** One of Search's filter pills. */
export type SearchFilter = "songs" | "coversAndRemixes" | "albums" | "artists" | "lyrics";

/**
 * The pills in the carousel's order while none is on. There's no "All". Every pill always shows,
 * before anything is typed too, so one can be picked before searching.
 */
export const SEARCH_FILTERS: readonly SearchFilter[] = [
  "songs",
  "coversAndRemixes",
  "albums",
  "artists",
  "lyrics",
];

/** How many results the query has for each pill's section. */
export type SearchFilterCounts = Readonly<Record<SearchFilter, number>>;

/** The pills on after tapping [filter]: an off pill comes to the front, an on pill turns off. */
export const toggleSearchFilter = (
  on: readonly SearchFilter[],
  filter: SearchFilter,
): SearchFilter[] => (on.includes(filter) ? on.filter((each) => each !== filter) : [filter, ...on]);

/**
 * How far each pill stands from its own place in the carousel while [on] are at the front, those
 * off keeping the carousel's order after them. [widthOf] is a pill's own, [gap] what parts them.
 */
export const searchFilterShifts = (
  on: readonly SearchFilter[],
  widthOf: (filter: SearchFilter) => number,
  gap: number,
): Record<SearchFilter, number> => {
  const startOf = (order: readonly SearchFilter[], filter: SearchFilter): number =>
    order.slice(0, order.indexOf(filter)).reduce((x, each) => x + widthOf(each) + gap, 0);
  const shown = [...on, ...SEARCH_FILTERS.filter((each) => !on.includes(each))];
  const shift = (filter: SearchFilter) => startOf(shown, filter) - startOf(SEARCH_FILTERS, filter);
  return {
    songs: shift("songs"),
    coversAndRemixes: shift("coversAndRemixes"),
    albums: shift("albums"),
    artists: shift("artists"),
    lyrics: shift("lyrics"),
  };
};

/**
 * The sections Search shows for the pills [on]: one per pill on that has results, in the pills'
 * order, each its full list and with no top result. Empty: Search as without filters.
 * A pill on with no results stays on and gives no section until a query finds some.
 */
export const searchFilterSections = (
  on: readonly SearchFilter[],
  counts: SearchFilterCounts,
): SearchFilter[] => on.filter((each) => counts[each] > 0);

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
