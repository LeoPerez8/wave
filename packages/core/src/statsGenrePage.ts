/**
 * A genre's page in Stats: what a tap on a bar of the genre podium opens. Its songs are the ones
 * the bar counted, weighed the same way (`familyPlays`), so its share is always the bar's.
 */
import type { GenreFamily } from "./genreMixes.ts";
import { familyPlays, type RecapSongGenre } from "./recap.ts";
import { rankSongPlays, STATS_PERIODS, type SongPlayTotals, type StatsPeriod } from "./stats.ts";

/** A genre family over a period. */
export interface StatsGenre {
  readonly family: GenreFamily;
  /** Its share (0 to 1) of the counted plays of the period's songs with a genre. */
  readonly share: number;
  /** Every song of the family played, most played first, each with its whole count. */
  readonly songs: readonly SongPlayTotals[];
}

/**
 * The family [key] over the songs [totals] sums, or null when none of its songs was played.
 * [songGenres] names songs as `genrePlayShares` does: a Library song by its id, a streamed one by
 * its video id.
 */
export const statsGenre = (
  totals: readonly SongPlayTotals[],
  songGenres: readonly RecapSongGenre[],
  key: string,
): StatsGenre | null => {
  const played = totals.map((entry) => ({
    entry,
    id: entry.song.kind === "library" ? entry.song.id : entry.song.videoId,
    countedPlays: entry.countedPlays,
  }));
  const { families, total } = familyPlays(played, songGenres);
  const found = families.get(key);
  if (found === undefined) return null;
  return {
    family: found.family,
    share: found.plays / total,
    songs: rankSongPlays(
      found.songs.map(({ entry }) => entry),
      Infinity,
    ),
  };
};

type Param = string | readonly string[] | undefined;

const first = (param: Param): string | undefined =>
  typeof param === "string" ? param : param?.[0];

/** Reads a genre page's route: its family's key and its period; undefined without either. */
export const statsGenreRoute = (
  family: Param,
  period: Param,
): { readonly family: string; readonly period: StatsPeriod } | undefined => {
  const key = first(family);
  const found = STATS_PERIODS.find((option) => option.id === first(period));
  return !key || found === undefined ? undefined : { family: key, period: found.id };
};
