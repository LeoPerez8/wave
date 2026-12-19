/**
 * Songs known only from their plays' snapshot (#2472; docs/spec.md, Track
 * identity): a song with no Library file and no known video, such as a song
 * deleted before recording keys existed or one only another phone streamed.
 * Rankings still show it, with the title, artist and cover its song keeps.
 *
 * It ranks by its song id, negated so it meets no Library file's
 * (`snapshotSongRef`), and a list shows it as a YT Music song whose video id
 * no YouTube video has (`snapshotSongVideoId`). Tapping it searches YouTube
 * Music for its credit (`snapshotSongSearch`) within the search allowance;
 * the same recording, by the rules imports use (`spotifyYtMatch`), plays and
 * its video is stored on the song, so the next tap needs no search. With no
 * match, it says so (`snapshotSongNotice`) and plays nothing.
 */

import { splitCredit } from "./credits.ts";
import type { Catalogue } from "./localisation.ts";
import type { ServiceTrack } from "./serviceTrack.ts";
import { spotifyYtMatch, type YtSongSearch } from "./spotifyImport.ts";
import type { SearchFailure } from "./searchAllowance.ts";
import type { TrackRef, YtSong } from "./ytMusic.ts";

/** A snapshot song's ranking id: its song id, negated so it meets no Library file's. */
export const snapshotSongRef = (songId: number): TrackRef => ({ kind: "library", id: -songId });

/** The song a ranking's [ref] is when it's a snapshot song (`snapshotSongRef`), else null. */
export const snapshotSongOf = (ref: TrackRef): number | null =>
  ref.kind === "library" && ref.id < 0 ? -ref.id : null;

const VIDEO_PREFIX = "song:";

/** The video id a snapshot song goes by in a list until its video is found: no YouTube id has a colon. */
export const snapshotSongVideoId = (songId: number): string => `${VIDEO_PREFIX}${songId}`;

/** The song [videoId] stands for when it's a snapshot song's (`snapshotSongVideoId`), else null. */
export const readSnapshotSongVideoId = (videoId: string): number | null => {
  if (!videoId.startsWith(VIDEO_PREFIX)) return null;
  const rest = videoId.slice(VIDEO_PREFIX.length);
  if (!/^[1-9]\d*$/.test(rest)) return null;
  return Number(rest);
};

/** A snapshot song as its song keeps it. */
export interface SnapshotSong {
  readonly title: string;
  /** The artist credit as shown ("A feat. B"). */
  readonly artist: string;
  readonly album: string | null;
  /** Null or 0 when unknown. */
  readonly durationMs: number | null;
}

/** What YouTube Music is searched for to find [song]: its title and each artist its credit names. */
export const snapshotSongSearch = (song: SnapshotSong): ServiceTrack => ({
  title: song.title,
  artists: splitCredit(song.artist),
  album: song.album,
  durationMs: song.durationMs !== null && song.durationMs > 0 ? song.durationMs : null,
});

/** What a search for a snapshot song found. */
export type SnapshotSongFind<S extends YtSong> =
  | { readonly kind: "found"; readonly song: S }
  | { readonly kind: "notFound" }
  | { readonly kind: "failed"; readonly reason: SearchFailure };

/**
 * What [answer], YouTube Music's results for [song] (`snapshotSongSearch`),
 * finds: the first that is its recording (`spotifyYtMatch`: the title with
 * remaster notes and featured credits aside, a shared artist, and the length
 * within 3 s when the song's is known), else no match. A failed search is
 * no answer, not a no match.
 */
export const snapshotSongFind = <S extends YtSong>(
  song: SnapshotSong,
  answer: YtSongSearch<S>,
): SnapshotSongFind<S> => {
  if (!answer.ok) return { kind: "failed", reason: answer.reason };
  const search = snapshotSongSearch(song);
  const match = spotifyYtMatch(search, answer.songs, search.durationMs === null);
  return match === null ? { kind: "notFound" } : { kind: "found", song: match };
};

/** What tapping the snapshot song [title] says when nothing plays: no match, offline, no answer or YT Music off. */
export const snapshotSongNotice = (
  find: Exclude<SnapshotSongFind<YtSong>, { readonly kind: "found" }>,
  title: string,
  strings: Catalogue,
): string => {
  if (find.kind === "notFound") return strings.library.snapshotSongNotFound(title);
  switch (find.reason) {
    case "offline":
      return strings.library.offline;
    case "disabled":
      return strings.library.ytMusicOffInSettings;
    case "failed":
      return strings.library.noAnswerTryLater;
  }
};
