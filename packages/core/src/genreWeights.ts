/** How much a song's genre and its genre hint count (spec #2100): a leaf every genre reader imports. */

/**
 * How much a genre hint weighs beside a confirmed genre (a song's own, or a confirmed
 * classification's): Magic Queue and the Genre mixes count a hinted song at this share.
 */
export const GENRE_HINT_WEIGHT = 0.5;

/** One genre key a song counts in, with how much it counts. */
export interface SongGenreWeight {
  /** A family key (`GenreFamily.key`). */
  readonly key: string;
  /** 1 for a genre of its own, `GENRE_HINT_WEIGHT` for a hint. */
  readonly weight: number;
  /** It is a hint: it may count a song in, and never alone take it out. */
  readonly hint: boolean;
}

/**
 * The genres a song counts in as Magic Queue weighs it ([genre] and [hint], family keys): its
 * genre at full weight, then its hint at `GENRE_HINT_WEIGHT`. A song has both only for a probable
 * genre beside its tag (`songHintFamilies`). The one rule every reader of a song's genre and hint
 * follows.
 */
export const songGenreWeights = (song: {
  readonly genre: string | null;
  readonly hint?: string | null | undefined;
}): readonly SongGenreWeight[] => {
  const weights: SongGenreWeight[] = [];
  if (song.genre != null && song.genre.trim() !== "")
    weights.push({ key: song.genre, weight: 1, hint: false });
  if (song.hint != null && song.hint.trim() !== "")
    weights.push({ key: song.hint, weight: GENRE_HINT_WEIGHT, hint: true });
  return weights;
};
