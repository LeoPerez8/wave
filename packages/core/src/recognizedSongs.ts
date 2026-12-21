import { localDays } from "./localDays.ts";
import type { AppLanguage } from "./localisation.ts";
import type { RecognizeMatch } from "./recognizeTile.ts";
import type { SongRowArtwork, SongRowFiles } from "./songRowView.ts";
import type { YtSong } from "./ytMusic.ts";

/**
 * How many recognized songs a phone keeps (docs/spec.md, "Recognize"): the newest, the
 * older ones dropped as a new one goes in.
 */
export const RECOGNIZED_SONGS_KEPT = 500;

/** A kept match's place in Recognized songs: its row and when the match arrived. */
export interface RecognizedSongTime {
  readonly id: number;
  /** When the match arrived, in milliseconds since the epoch. */
  readonly at: number;
}

/** Newest first: the latest match, and of two in the same millisecond the row kept last. */
const newestFirst = (a: RecognizedSongTime, b: RecognizedSongTime): number =>
  b.at - a.at || b.id - a.id;

/** A local calendar day of Recognized songs, its newest match first. */
export interface RecognizedSongDay<T> {
  readonly key: string;
  readonly title: string;
  readonly songs: readonly T[];
}

/**
 * Recognized songs by local calendar day, newest first, headed "Today", "Yesterday", then the
 * date in [language] (with its year when it isn't this year's); [now] makes the headers
 * deterministic.
 */
export const recognizedSongDays = <T extends RecognizedSongTime>(
  songs: readonly T[],
  now = Date.now(),
  language: AppLanguage = "en",
): readonly RecognizedSongDay<T>[] =>
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
  localDays([...songs].sort(newestFirst), (song) => song.at, now, language, false).map(
    ({ key, title, items }) => ({ key, title, songs: items }),
  );

/** The rows past the newest [kept], oldest first: what a new match drops. */
export const recognizedSongsDropped = (
  songs: readonly RecognizedSongTime[],
  kept = RECOGNIZED_SONGS_KEPT,
): readonly number[] => {
  if (songs.length <= kept) return [];
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
  const oldestFirst = [...songs].sort((a, b) => newestFirst(b, a));
  return oldestFirst.slice(0, songs.length - kept).map((song) => song.id);
};

/**
 * A recognized song's cover: Shazam's, else the Library song's it resolved to ([files], while
 * that song is still there), else the result's own (YT Music's).
 */
export const recognizedSongArtwork = <S extends YtSong>(
  match: RecognizeMatch<S>,
  files: SongRowFiles | null,
): SongRowArtwork => {
  if (match.song.coverUrl !== null)
    return { kind: "remote", url: match.song.coverUrl, size: "thumbnail" };
  if (files !== null) return { kind: "file", files };
  const url = match.result?.song.artworkUrl ?? null;
  return url === null ? { kind: "placeholder" } : { kind: "remote", url, size: "thumbnail" };
};
