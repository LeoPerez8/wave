import { createPlaylistFinder } from "./findInPlaylist.ts";
import { localDays } from "./localDays.ts";
import type { AppLanguage } from "./localisation.ts";

/** What a play showed when it started, independent of Library membership. */
export interface PlaySnapshot {
  readonly title: string;
  readonly artist: string;
  readonly album: string | null;
  readonly artworkPath: string | null;
  readonly thumbPath: string | null;
  /** Original remote cover for a streamed play; local paths remain null. */
  readonly artworkUrl?: string | null;
}

/** A local calendar day of listening, with the newest plays first. */
export interface ListeningHistoryDay<T> {
  readonly key: string;
  readonly title: string;
  readonly plays: readonly T[];
}

/** Groups history in the phone's timezone, headed in [language]; [now] makes day headers deterministic. */
export const listeningHistoryDays = <T extends { readonly startedAt: number }>(
  plays: readonly T[],
  now = Date.now(),
  language: AppLanguage = "en",
): readonly ListeningHistoryDay<T>[] =>
  localDays(
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
    [...plays].sort((a, b) => b.startedAt - a.startedAt),
    (play) => play.startedAt,
    now,
    language,
    true,
  ).map(({ key, title, items }) => ({ key, title, plays: items }));

/** Search matching over saved metadata; plays retain their supplied chronological order. */
export const findListeningHistory = <T extends { readonly snapshot: PlaySnapshot }>(
  plays: readonly T[],
  query: string,
): readonly T[] => {
  const found = createPlaylistFinder(plays, (play) => play.snapshot).find(query);
  return found === null ? plays : found.map((index) => plays[index]!);
};

/** What a history row does now and how it shows. */
export interface ListeningHistoryRowState {
  /**
   * What activating the row plays: its Library song, its stream, its song as a YouTube Music
   * search finds it (a song known only from its plays, #2472), or nothing.
   */
  readonly replays: "library" | "stream" | "search" | null;
  /** Its Library song has no file yet: shown as a missing song is elsewhere. */
  readonly missing: boolean;
  /** Dimmed: the song left the Library and no stream can play. */
  readonly unavailable: boolean;
  /** Nothing to play or to open a menu for. */
  readonly disabled: boolean;
}

/**
 * A play replays its Library song, else its stream while YT Music is on and
 * YouTube hasn't refused that video ([refused], known this session). With
 * [searches] (the phone), a play whose song has neither ([songId], known only
 * from its plays) searches YouTube Music for it while YT Music is on.
 */
export const listeningHistoryRowState = (
  play: {
    readonly song: { readonly path: string | null } | null;
    readonly streamedSong: { readonly videoId: string } | null;
    readonly songId?: number | null;
  },
  ytMusic: boolean,
  refused: ReadonlySet<string>,
  searches = false,
): ListeningHistoryRowState => {
  const { song, streamedSong } = play;
  const streams = streamedSong !== null && ytMusic && !refused.has(streamedSong.videoId);
  const search =
    searches &&
    ytMusic &&
    song === null &&
    streamedSong === null &&
    play.songId !== null &&
    play.songId !== undefined;
  return {
    replays: song !== null ? "library" : streams ? "stream" : search ? "search" : null,
    missing: song !== null && song.path === null,
    unavailable: song === null && !streams && !search,
    disabled: song === null && streamedSong === null && !search,
  };
};

/**
 * The songs checked plays act on: a song played twice is two rows but one
 * song, so each Library song (by id) and each stream (by video) comes once,
 * as its first play in [plays]. A play whose song left with no stream acts on
 * nothing.
 */
export const listeningHistorySongs = <
  P extends {
    readonly song: { readonly id: number } | null;
    readonly streamedSong: { readonly videoId: string } | null;
  },
>(
  plays: readonly P[],
): readonly P[] => {
  const seen = new Set<string>();
  return plays.filter(({ song, streamedSong }) => {
    const key =
      song !== null
        ? `song:${song.id}`
        : streamedSong !== null
          ? `video:${streamedSong.videoId}`
          : null;
    if (key === null || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};
