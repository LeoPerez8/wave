/** Genres month by month on Stats' Taste and Library page (#2913). */
import { formatDate } from "./formatting.ts";
import { statsSongFamilies, type GenreFamily } from "./genreMixes.ts";
import type { AppLanguage } from "./localisation.ts";
import type { RecapSongGenre } from "./recap.ts";
import { monthInitial, type ListeningSpan } from "./statsListening.ts";

/** A song's counted plays of Wave's own in one of the months, by its place among them. */
export interface GenreMonthPlays {
  readonly month: number;
  /** A Library song by its id, a streamed one by its video id, as [RecapSongGenre] names them. */
  readonly id: number | string;
  readonly countedPlays: number;
}

export interface StatsGenreMonths {
  /** The largest families over all the months, first the largest, each with its share (0 to 1). */
  readonly families: readonly { readonly family: GenreFamily; readonly share: number }[];
  /** Every other family's share together; 0 when there is none. */
  readonly other: number;
  /**
   * A column a month, oldest first: each family's share of the month in their order, then the
   * others'. Null for a month in which no song with a genre was played.
   */
  readonly months: readonly (readonly number[] | null)[];
  readonly axis: readonly string[];
  /** The first and the last month in full: "January 2026". */
  readonly from: string;
  readonly to: string;
}

const FAMILIES = 3;
/** One month alone says nothing the genre podium doesn't. */
const MINIMUM_MONTHS = 2;
const MINIMUM_PLAYS = 10;

/**
 * The three largest genre families and the others in each of [spans], weighed as the podium
 * weighs them (`familyPlays`); null with too little to say.
 */
export const statsGenreMonths = (
  plays: readonly GenreMonthPlays[],
  songGenres: readonly RecapSongGenre[],
  spans: readonly ListeningSpan[],
  language: AppLanguage,
): StatsGenreMonths | null => {
  const tags = new Map(songGenres.map((tag) => [tag.id, tag]));
  const resolved = new Map<string, GenreFamily[]>();
  const byMonth = spans.map(() => ({
    total: 0,
    families: new Map<string, { family: GenreFamily; plays: number }>(),
  }));
  // Preserve the input order within each month, including fractional shares.
  for (const play of plays) {
    const month = byMonth[play.month];
    const tag = tags.get(play.id);
    if (!month || !tag || play.countedPlays <= 0) continue;
    const key = JSON.stringify([
      tag.genre,
      tag.genres,
      "besideGenre" in tag ? tag.besideGenre : null,
    ]);
    let families = resolved.get(key);
    if (!families) {
      families = statsSongFamilies(tag);
      resolved.set(key, families);
    }
    if (families.length === 0) continue;
    month.total += play.countedPlays;
    for (const family of families) {
      const entry = month.families.get(family.key) ?? { family, plays: 0 };
      entry.plays += play.countedPlays / families.length;
      month.families.set(family.key, entry);
    }
  }
  const heard = byMonth.filter(({ total }) => total > 0);
  const total = heard.reduce((sum, month) => sum + month.total, 0);
  if (heard.length < MINIMUM_MONTHS || total < MINIMUM_PLAYS) return null;
  const sums = new Map<string, { family: GenreFamily; plays: number }>();
  for (const { families } of heard)
    for (const [key, { family, plays: ofMonth }] of families)
      sums.set(key, { family, plays: (sums.get(key)?.plays ?? 0) + ofMonth });
  const largest = [...sums.values()]
    .sort((a, b) => b.plays - a.plays || (a.family.name < b.family.name ? -1 : 1))
    .slice(0, FAMILIES);
  const rest = (shares: readonly number[]) => {
    const left = 1 - shares.reduce((sum, share) => sum + share, 0);
    // What rounding leaves of a whole isn't a family.
    return left < 1e-9 ? 0 : left;
  };
  const months = byMonth.map((month) => {
    if (month.total === 0) return null;
    const shares = largest.map(
      ({ family }) => (month.families.get(family.key)?.plays ?? 0) / month.total,
    );
    return [...shares, rest(shares)];
  });
  const families = largest.map(({ family, plays: ofFamily }) => ({
    family,
    share: ofFamily / total,
  }));
  const name = (span: ListeningSpan) =>
    formatDate(language, span.start, { month: "long", year: "numeric" });
  return {
    families,
    other: rest(families.map(({ share }) => share)),
    months,
    axis: spans.map(({ start }) => monthInitial(start, language)),
    from: name(spans[0]!),
    to: name(spans.at(-1)!),
  };
};
