import { localDays } from "./localDays.ts";
import type { AppLanguage } from "./localisation.ts";
import { queueSongTrackId, type QueueSong, type UnsearchedSong } from "./playlistEntries.ts";
import { heardSong, type RecognizeTrack } from "./recognition.ts";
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
  localDays([...songs].sort(newestFirst), (song) => song.at, now, language, false).map(
    ({ key, title, items }) => ({ key, title, songs: items }),
  );

/** The rows past the newest [kept], oldest first: what a new match drops. */
export const recognizedSongsDropped = (
  songs: readonly RecognizedSongTime[],
  kept = RECOGNIZED_SONGS_KEPT,
): readonly number[] => {
  if (songs.length <= kept) return [];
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

/** The Library as a kept match looks its song up: its songs, and the one a song without a file is. */
export interface RecognizedLibrary<L extends RecognizeTrack> {
  readonly tracks: readonly L[];
  readonly find: (song: UnsearchedSong) => L | null;
}

/**
 * The songs selected [matches] act as, in their order: the Library song or the YT Music song
 * each resolved to, and an unsearched song for one never found. A match whose lookup was
 * cancelled, or whose Library song is gone, is looked for in the Library again, as its card
 * does. A song recognized more than once is acted on once.
 */
export const recognizedSongsActedOn = <L extends RecognizeTrack, S extends YtSong>(
  matches: readonly RecognizeMatch<S>[],
  { tracks, find }: RecognizedLibrary<L>,
): readonly QueueSong<S, L>[] => {
  const byId = new Map(tracks.map((track) => [track.id, track]));
  const actsAs = ({ song: heard, result }: RecognizeMatch<S>): QueueSong<S, L> => {
    if (result?.kind === "stream") return { source: "stream", song: result.song };
    if (result === null || result.kind === "library") {
      const known = result === null ? undefined : byId.get(result.trackId);
      const track = known ?? find(heardSong(heard));
      if (track !== null) return { source: "library", track };
    }
    const { title, artists, album, durationMs, artworkUrl } = result?.song ?? heardSong(heard);
    return { source: "unsearched", song: { title, artists, album, durationMs, artworkUrl } };
  };
  const songs = new Map<string, QueueSong<S, L>>();
  for (const match of matches) {
    const song = actsAs(match);
    const id = queueSongTrackId(song);
    if (!songs.has(id)) songs.set(id, song);
  }
  return [...songs.values()];
};
