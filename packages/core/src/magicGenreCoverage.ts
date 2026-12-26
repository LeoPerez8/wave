/**
 * How many of a Magic Queue batch's streamed candidates have a genre known (docs/spec.md, App log,
 * Magic Queue genres), and the shares read back from the log. A line holds counts only.
 */
import { streamGenreKeys, type StreamGenres } from "./magicQueue.ts";
import type { RankedRadioSong } from "./radioRanking.ts";
import type { YtAlbumSong } from "./ytDiscover.ts";

/** One of a batch's rankings, and what it read of each stream's own genre. */
export interface MagicRanking {
  readonly songs: readonly RankedRadioSong[];
  readonly genresOf: (videoId: string) => StreamGenres | null | undefined;
}

/** Some songs by where their genre comes from. */
export interface MagicGenreCounts {
  /** Their own, confirmed or probable. */
  readonly own: number;
  /** Only their artist's. */
  readonly artist: number;
  readonly none: number;
  /** Of those with [none], how many the Last.fm labels that ship with Wave would give one. */
  readonly lastFm: number;
}

export interface MagicGenreCoverage {
  readonly ranked: MagicGenreCounts;
  readonly taken: MagicGenreCounts;
}

const noCounts = () => ({ own: 0, artist: 0, none: 0, lastFm: 0 });

/**
 * Counts the streams of a batch's [rankings], each song once, and those among the tracks it
 * [taken]. [lastFm] says whether a song would get a genre from the Last.fm labels. A song per
 * step, for a background slice.
 */
export function* magicGenreCoverageSteps(
  rankings: readonly MagicRanking[],
  taken: ReadonlySet<string>,
  lastFm: (song: YtAlbumSong) => boolean,
): Generator<void, MagicGenreCoverage> {
  const counts = { ranked: noCounts(), taken: noCounts() };
  const seen = new Set<string>();
  for (const { songs, genresOf } of rankings)
    for (const { trackId, source, song, genre } of songs) {
      yield;
      if (source !== "stream" || song === null || seen.has(trackId)) continue;
      seen.add(trackId);
      const own = streamGenreKeys(genresOf(song.videoId));
      const from =
        own.genre !== null || own.hint !== null ? "own" : genre !== null ? "artist" : "none";
      const filled = from === "none" && lastFm(song);
      for (const count of taken.has(trackId) ? [counts.ranked, counts.taken] : [counts.ranked]) {
        count[from] += 1;
        if (filled) count.lastFm += 1;
      }
    }
  return counts;
}

const songsOf = ({ own, artist, none }: MagicGenreCounts): number => own + artist + none;

const countsText = (counts: MagicGenreCounts): string => {
  // not UI text: the app log's line
  return `${songsOf(counts)} own=${counts.own} artist=${counts.artist} none=${counts.none} lastfm=${counts.lastFm}`;
};

/** The app log's line for a batch. */
export const magicGenreCoverageLine = ({ ranked, taken }: MagicGenreCoverage): string => {
  // not UI text: the app log's line
  return `Magic Queue batch genres: ranked=${countsText(ranked)} taken=${countsText(taken)}`;
};

const COUNTS = "\\d+ own=(\\d+) artist=(\\d+) none=(\\d+) lastfm=(\\d+)";
const LINE = new RegExp(`Magic Queue batch genres: ranked=${COUNTS} taken=${COUNTS}\\s*$`);

/** The batch a log's [line] tells of (`magicGenreCoverageLine`), or null for any other line. */
export const parseMagicGenreCoverageLine = (line: string): MagicGenreCoverage | null => {
  const match = LINE.exec(line);
  if (match === null) return null;
  const countsFrom = (at: number): MagicGenreCounts => ({
    own: Number(match[at]),
    artist: Number(match[at + 1]),
    none: Number(match[at + 2]),
    lastFm: Number(match[at + 3]),
  });
  return { ranked: countsFrom(1), taken: countsFrom(5) };
};

/** Shares from 0 to 1, or null without a song to count. */
export interface MagicGenreRates {
  readonly songs: number;
  /** Of the [songs], those without a genre. */
  readonly none: number | null;
  /** Of those without a genre, the ones Last.fm would give one. */
  readonly lastFm: number | null;
}

/** The rates of all [batches]' songs together. */
export const magicGenreCoverageRates = (
  batches: readonly MagicGenreCoverage[],
): {
  readonly batches: number;
  readonly ranked: MagicGenreRates;
  readonly taken: MagicGenreRates;
} => {
  const ratesOf = (all: readonly MagicGenreCounts[]): MagicGenreRates => {
    const sum = (count: (one: MagicGenreCounts) => number) =>
      all.reduce((total, one) => total + count(one), 0);
    const songs = sum(songsOf);
    const none = sum((one) => one.none);
    return {
      songs,
      none: songs === 0 ? null : none / songs,
      lastFm: none === 0 ? null : sum((one) => one.lastFm) / none,
    };
  };
  return {
    batches: batches.length,
    ranked: ratesOf(batches.map(({ ranked }) => ranked)),
    taken: ratesOf(batches.map(({ taken }) => taken)),
  };
};
