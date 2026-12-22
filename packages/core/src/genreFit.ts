/** Whether a song's genre fits a seed's: what Magic Queue's ranking weighs and its play log says. */
import {
  GENRE_AFFINITY_THRESHOLD,
  genreAffinity,
  type GenreProfile,
  type GenreProfileOf,
} from "./genreAffinity.ts";
import { songGenreWeights } from "./genreWeights.ts";

export const GENRE_FITS = ["fits", "differs", "unknown"] as const;

/** `unknown` when the seed or the song has no genre known. */
export type GenreFit = (typeof GENRE_FITS)[number];

/**
 * How a candidate's genres fit [seed]'s: `differs` when they are all too far from it.
 * [ownGenre]: its genre and hint are its own (a Library song's, or a stream's known one), not a
 * guess from its artists, which their profiles weigh instead.
 */
export const genreFit = (
  seed: GenreProfile | null | undefined,
  profileOf: GenreProfileOf,
  candidate: { readonly genre: string | null; readonly hint?: string | null },
  ownGenre: boolean,
  artists: readonly string[],
): GenreFit => {
  if (seed == null || seed.size === 0) return "unknown";
  const weights = ownGenre ? songGenreWeights(candidate) : [];
  const own = weights.filter((genre) => !genre.hint);
  const profiles =
    own.length > 0
      ? own.map((genre) => new Map([[genre.key, 1]]))
      : artists.flatMap((artist) => {
          const profile = profileOf(artist);
          return profile == null || profile.size === 0 ? [] : [profile];
        });
  // A hint never makes a song differ on its own: it only clears one that fits the seed.
  const hints = own.length > 0 ? [] : weights.filter((genre) => genre.hint);
  const closest = Math.max(
    0,
    ...[...profiles, ...hints.map((genre) => new Map([[genre.key, 1]]))].map((profile) =>
      genreAffinity(seed, profile),
    ),
  );
  if (closest >= GENRE_AFFINITY_THRESHOLD) return "fits";
  return profiles.length === 0 ? "unknown" : "differs";
};
