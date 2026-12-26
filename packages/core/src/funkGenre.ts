/** What a genre's name says of Brazilian funk, for where Library › Genres files a song (#2855). */
import {
  BRAZILIAN_FUNK_FAMILY,
  genreFamily,
  genreTagKey,
  genreTagParts,
  isAmbiguousFunk,
} from "./genreMixes.ts";
import type { NamedGenre } from "./genreNames.ts";

const SOUL_AND_FUNK = /^(?:soul(?:and|n|e|y|et|und)?funk|funk(?:and|n|e|y|et|und)?soul)$/;

/**
 * Whether [tag] is the stores' one name for soul, American funk or Brazilian funk: those two words
 * alone, in either order, however they are joined ("Soul & Funk", "Funk / Soul"). The mixes don't
 * ask it. A ";" parts two genres, so it joins nothing.
 */
export const isSoulAndFunk = (tag: string): boolean =>
  !tag.includes(";") && SOUL_AND_FUNK.test(genreTagKey(tag));

/** The genres in [tag] as Library › Genres reads it: `genreTagParts`, with soul and funk kept as one name. */
export const listedGenreParts = (tag: string): string[] => {
  const values = tag.split(";");
  return SOUL_AND_FUNK.test(genreTagKey(tag)) || values.some(isSoulAndFunk)
    ? values.flatMap((value) => (isSoulAndFunk(value) ? [value] : genreTagParts(value)))
    : genreTagParts(tag);
};

const isAmbiguous = (part: string): boolean => isAmbiguousFunk(part) || isSoulAndFunk(part);

/** What a name says when it is about funk. */
export interface FunkGenre {
  /** One of its genres is Brazilian funk outright ("Funk Carioca"). */
  readonly brazilian: boolean;
  /** It holds a store's name for either funk ("Soul & Funk", "Funk") and no other music. */
  readonly ambiguous: boolean;
}

/** What the genre tag [tag] says of Brazilian funk; null when it says nothing. */
export const funkGenre = (tag: string): FunkGenre | null => {
  const parts = listedGenreParts(tag).filter((part) => part.trim() !== "");
  const isBrazilian = (part: string) => genreFamily(part)?.key === BRAZILIAN_FUNK_FAMILY.key;
  const brazilian = parts.some(isBrazilian);
  const ambiguous =
    parts.some(isAmbiguous) && parts.every((part) => isAmbiguous(part) || isBrazilian(part));
  return brazilian || ambiguous ? { brazilian, ambiguous } : null;
};

/**
 * [genres] of a song with no file, as Library › Genres files a song's (#2855): a store's name for
 * either funk gives way to an outright one beside it, else to the family's own when a Library song
 * of one of its artists says so ([artistKnown], asked only then). The client's `genre_filings` view
 * says the same of the Library's songs.
 */
export const filedAsFunk = <G extends NamedGenre>(
  genres: readonly G[],
  artistKnown: () => boolean,
): readonly (G | NamedGenre)[] => {
  const said = genres.map((genre) => ({ genre, funk: funkGenre(genre.name) }));
  const others = said.filter(({ funk }) => funk?.ambiguous !== true);
  if (others.length === said.length) return genres;
  const kept = others.map(({ genre }) => genre);
  if (others.some(({ funk }) => funk?.brazilian === true)) return kept;
  return artistKnown() ? [{ name: BRAZILIAN_FUNK_FAMILY.name, probable: true }, ...kept] : genres;
};
