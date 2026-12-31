/**
 * Stats' Taste and Library page: when the music heard came out, as a musical age and as plays by
 * decade (#2912).
 */
import { rankPlays, type PlayTotals } from "./stats.ts";
import { releaseAnswerKey, typedReleaseDateOf, type ReleaseKeySong } from "./typedReleaseDate.ts";
import type { ReleaseAnswer } from "./releaseLookup.ts";

/** A song's counted plays, and what says when it came out. */
export interface PlayedRelease extends PlayTotals, ReleaseKeySong {
  /** Whether it has a file: the lookup keeps such a song's first release as its [original]. */
  readonly inLibrary: boolean;
  /** Its original-date tag, or the first release the lookup kept. */
  readonly original: string | null;
  /** Its tag's year. */
  readonly year: number | null;
}

/** Counted plays of music released in [releaseYear]. */
export interface ReleasedPlays {
  readonly releaseYear: number;
  readonly countedPlays: number;
}

/** Plays by decade of release, oldest first, each one between the first and the last. */
export interface PlaysByDecade {
  /** Every dated play, including any before the first displayed decade. */
  readonly total: number;
  readonly bars: readonly {
    readonly decade: number;
    readonly plays: number;
    /** How many songs its page lists (`decadeSongs`). */
    readonly songs: number;
  }[];
  /** The index of the decade played most, and its share of the plays with a known year. */
  readonly strongest: number;
  readonly percent: number;
}

/** Before this no recording was sold: a tag's mistake. */
const FIRST_YEAR = 1900;
const REMASTER = /\bre-?master/iu;

/** The keys (`releaseAnswerKey`) of the stored lookup answers `releaseYearsSteps` needs, a song a step. */
export function* playedReleaseKeysSteps(
  songs: readonly PlayedRelease[],
): Generator<void, string[]> {
  const keys: string[] = [];
  for (const song of songs) {
    if (!song.inLibrary && song.original === null) keys.push(releaseAnswerKey(song));
    yield;
  }
  return keys;
}

/**
 * Each of [songs] with the year it first came out: a date the owner [typed], else the first
 * release Wave knows, else its tag's year. Left out without one, as is a remaster whose first
 * release isn't known: its tag dates the remaster.
 */
export function* releaseYearsSteps<A extends PlayedRelease>(
  songs: readonly A[],
  typed: Readonly<Record<string, string>>,
  answerOf: (key: string) => ReleaseAnswer | undefined,
  currentYear: number,
): Generator<void, (A & ReleasedPlays)[]> {
  const dated: (A & ReleasedPlays)[] = [];
  for (const song of songs) {
    const answer =
      song.inLibrary || song.original !== null ? undefined : answerOf(releaseAnswerKey(song));
    const first =
      typedReleaseDateOf(typed, song) ??
      song.original ??
      (answer?.source === "first-release" ? answer.date : null);
    const remaster = REMASTER.test(song.title) || REMASTER.test(song.album ?? "");
    const releaseYear =
      first !== null ? Number(first.slice(0, 4)) : remaster ? null : (song.year ?? null);
    if (releaseYear !== null && releaseYear >= FIRST_YEAR && releaseYear <= currentYear)
      dated.push({ ...song, releaseYear });
    yield;
  }
  return dated;
}

const AGE_MINIMUM_PLAYS = 50;
const AGE_YEARS = 5;
const AGE_MAX = 100;
/** The age music is taken to be heard at first, and how long a release takes to weigh in full. */
const GROWN_UP = 18;

/** How much a play of [year]'s music weighs, in twentieths: 2 this year, up to 20 at 18 years. */
const ageWeight = (year: number, currentYear: number): number =>
  Math.min(20, 2 + currentYear - year);

/**
 * The musical age (#2903): 18 plus the years since the middle of the five release years in a row
 * that weigh most, the middle ones of a tie. Null under 50 plays.
 */
export const statsMusicalAge = (
  released: readonly ReleasedPlays[],
  currentYear: number,
): number | null => {
  const weights = new Map<number, number>();
  let plays = 0;
  let oldest = currentYear;
  for (const { releaseYear, countedPlays } of released) {
    plays += countedPlays;
    oldest = Math.min(oldest, releaseYear);
    weights.set(
      releaseYear,
      (weights.get(releaseYear) ?? 0) + countedPlays * ageWeight(releaseYear, currentYear),
    );
  }
  if (plays < AGE_MINIMUM_PLAYS) return null;
  let most = 0;
  let middles: number[] = [];
  const reach = (AGE_YEARS - 1) / 2;
  for (let middle = oldest - reach; middle <= currentYear - reach; middle++) {
    let weight = 0;
    for (let year = middle - reach; year <= middle + reach; year++)
      weight += weights.get(year) ?? 0;
    if (weight > most) [most, middles] = [weight, []];
    if (weight === most) middles.push(middle);
  }
  const middle = middles[Math.floor(middles.length / 2)]!;
  return Math.min(AGE_MAX, currentYear - middle + GROWN_UP);
};

const DECADES_MINIMUM_PLAYS = 10;

const decadeOf = (year: number): number => Math.floor(year / 10) * 10;

/**
 * The first decade to show: one before an empty decade with under 1% of the plays is a stray tag,
 * and showing it would start the chart with decades of nothing.
 */
const firstDecade = (sums: ReadonlyMap<number, number>, total: number): number => {
  const [first, ...later] = [...sums.keys()].sort((a, b) => a - b);
  const stray = later.length > 0 && !sums.has(first! + 10) && sums.get(first!)! < total / 100;
  return stray
    ? firstDecade(new Map([...sums].filter(([decade]) => decade !== first)), total)
    : first!;
};

/** The counted plays by decade of release; null with too few to say anything. */
export const playsByDecade = (released: readonly ReleasedPlays[]): PlaysByDecade | null => {
  const sums = new Map<number, number>();
  const songs = new Map<number, number>();
  let total = 0;
  for (const { releaseYear, countedPlays } of released) {
    const decade = decadeOf(releaseYear);
    sums.set(decade, (sums.get(decade) ?? 0) + countedPlays);
    songs.set(decade, (songs.get(decade) ?? 0) + 1);
    total += countedPlays;
  }
  if (total < DECADES_MINIMUM_PLAYS) return null;
  const first = firstDecade(sums, total);
  const last = Math.max(...sums.keys());
  const bars = Array.from({ length: (last - first) / 10 + 1 }, (_, at) => {
    const decade = first + at * 10;
    return { decade, plays: sums.get(decade) ?? 0, songs: songs.get(decade) ?? 0 };
  });
  const strongest = bars.reduce(
    (best, { plays }, at) => (plays >= bars[best]!.plays ? at : best),
    0,
  );
  return { bars, total, strongest, percent: Math.round((bars[strongest]!.plays / total) * 100) };
};

/** The songs released in the decade starting in [decade], ranked as Stats ranks songs. */
export const decadeSongs = <A extends PlayTotals & ReleasedPlays>(
  songs: readonly A[],
  decade: number,
): A[] =>
  rankPlays(
    songs.filter(({ releaseYear }) => decadeOf(releaseYear) === decade),
    Infinity,
  );

/** How many of the Library's songs have a counted play. */
export interface LibraryHeard {
  readonly songs: number;
  readonly heard: number;
}

/** How much of the Library was heard and how many songs never were; null while nothing was. */
export const statsLibraryHeard = ({ songs, heard }: LibraryHeard) =>
  heard === 0 ? null : { songs, heard, share: heard / songs, never: songs - heard };

/** Reads a decade's route, its first year ("1990"); undefined for anything else. */
export const statsDecadeRoute = (param: string | readonly string[] | undefined) =>
  typeof param === "string" && /^\d{3}0$/u.test(param) ? Number(param) : undefined;
