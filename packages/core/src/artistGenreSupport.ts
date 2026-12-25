/**
 * Whether an artist supports a genre label some source gave one of their songs (spec #2805). A
 * source without vote counts, such as the Last.fm 2020 index, can carry a joke tag, so a specific
 * label counts only beside other evidence about the artist.
 */

import { isBroadGenre } from "./broadGenres.ts";
import { genreFamily, genreTagParts } from "./genreMixes.ts";

/** The least other songs by the artist that support a label. */
const SUPPORTING_SONGS = 2;
/** The least share of the artist's other songs those are. */
const SUPPORTING_SHARE = 0.2;

const familyKey = (label: string): string | null => genreFamily(label)?.key ?? null;

/**
 * Whether [label], given to one song, fits its artist: it is broad (`isBroadGenre`), one of
 * the artist's [knownGenres] (from any source) is of its family, or at least two of [otherLabels], and 20% of
 * them, are. [otherLabels] has one label for each of the artist's other songs in the source, never
 * the song's own. A label outside the family table is a family of its own (`genreFamily`).
 */
export const artistSupportsGenre = (
  label: string,
  otherLabels: readonly string[],
  knownGenres: readonly string[] = [],
): boolean => {
  if (isBroadGenre(label)) return true;
  const family = familyKey(label);
  if (family === null) return false;
  if (knownGenres.flatMap(genreTagParts).some((genre) => familyKey(genre) === family)) return true;
  // Each distinct label's family is looked up once: an artist's songs share a few labels.
  const songs = new Map<string, number>();
  for (const other of otherLabels) songs.set(other, (songs.get(other) ?? 0) + 1);
  let supporting = 0;
  for (const [other, count] of songs) if (familyKey(other) === family) supporting += count;
  return supporting >= SUPPORTING_SONGS && supporting >= otherLabels.length * SUPPORTING_SHARE;
};
