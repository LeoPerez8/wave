/** What a genre's name says of Brazilian funk, for where Library › Genres files a song (#2855). */
import {
  BRAZILIAN_FUNK_FAMILY,
  genreFamily,
  genreTagParts,
  isAmbiguousFunk,
} from "./genreMixes.ts";

/** What a name says when it is about funk. */
export interface FunkGenre {
  /** One of its genres is Brazilian funk outright ("Funk Carioca"). */
  readonly brazilian: boolean;
  /** It holds a store's name for either funk ("Soul & Funk", "Funk") and no other music. */
  readonly ambiguous: boolean;
}

/** What the genre tag [tag] says of Brazilian funk; null when it says nothing. */
export const funkGenre = (tag: string): FunkGenre | null => {
  const parts = genreTagParts(tag).filter((part) => part.trim() !== "");
  const isBrazilian = (part: string) => genreFamily(part)?.key === BRAZILIAN_FUNK_FAMILY.key;
  const brazilian = parts.some(isBrazilian);
  const ambiguous =
    parts.some(isAmbiguousFunk) &&
    parts.every((part) => isAmbiguousFunk(part) || isBrazilian(part));
  return brazilian || ambiguous ? { brazilian, ambiguous } : null;
};
