/**
 * The Favorites screen's Download (docs/spec.md, Favorites): a playlist's
 * Download over the favorites, which also brings back the starred missing
 * songs. Favorites without a file download as a playlist's YT Music and
 * unsearched entries do (`ytPlaylistDownload`); a starred Library song whose
 * file is gone downloads as a missing song (`missingSongJob`), filling in its
 * Track. Both wait under the Favorites group (`FAVORITES_ORIGIN`). It offers
 * the playlist's entries, and nothing once every favorite has a file: no
 * Downloaded.
 */

import type { DownloadOrigin } from "./downloadGroups.ts";
import type { AppLanguage } from "./localisation.ts";
import { missingSongJobId, missingSongTrackId } from "./missingSongDownload.ts";
import type { PlaylistItem } from "./playlistEntries.ts";
import type { UnsearchedSongJob } from "./unsearchedDownload.ts";
import type { YtDownloadJournalJob } from "./ytDownloads.ts";
import type { YtSong } from "./ytMusic.ts";
import {
  ytPlaylistDownload,
  ytPlaylistDownloadButton,
  type YtListDownloadButtonState,
  type YtPlaylistDownload,
  type YtPlaylistDownloadAction,
} from "./ytSongsDownload.ts";

/**
 * Where the Favorites screen's Download waits in Settings › Downloads ›
 * Downloading: the group "Favorites".
 */
export const FAVORITES_ORIGIN: DownloadOrigin = {
  kind: "favorites",
  id: "favorites",
  name: "Favorites",
};

/** A favorite as its Download takes it: a Library song (missing without a path), or one without a file. */
export type FavoritesDownloadEntry<S extends YtSong = YtSong> = PlaylistItem<
  S,
  { readonly id: number; readonly path: string | null }
>;

export interface FavoritesDownloadInput<S extends YtSong> {
  /** Whether the Library already has a song (`libraryFinder`). */
  readonly inLibrary: (song: S | UnsearchedSongJob) => boolean;
  /** The download journal's snapshot. */
  readonly jobs: readonly YtDownloadJournalJob[];
  /** The progress line's language; English when absent. */
  readonly language?: AppLanguage;
  /** Whether the Favorites group is paused: its line then reads "Paused · N of M". */
  readonly paused?: boolean;
}

/** Where the Favorites Download stands, and what acting on it does. */
export interface FavoritesDownload<S extends YtSong = YtSong> extends YtPlaylistDownload<
  S | UnsearchedSongJob
> {
  /** The starred missing songs' Tracks Download asks for, in list order. */
  readonly missingToDownload: readonly number[];
  /** The starred missing songs' Tracks Retry Failed asks for again, in list order. */
  readonly missingToRetry: readonly number[];
}

/**
 * A missing song as the playlist decision lists it: its job's id, and no title or artist, so
 * it never shares another song's job (a missing song's download fills in its own Track).
 */
const missingStandIn = (trackId: number): YtSong => ({
  videoId: missingSongJobId(trackId),
  title: "",
  artists: [],
  album: null,
  durationMs: null,
  artworkUrl: null,
  explicit: false,
});

const isMissing = (song: YtSong): boolean => missingSongTrackId(song.videoId) !== null;

/**
 * Where downloading [entries], the Favorites list, stands: the playlist decision over its
 * favorites without a file and its starred missing songs together, one progress line and one
 * Cancel for both; Download and Retry Failed split into the YT Music songs (`toDownload`,
 * `toRetry`) and the missing songs' Tracks (`missingToDownload`, `missingToRetry`).
 */
export const favoritesDownload = <S extends YtSong>(
  entries: readonly FavoritesDownloadEntry<S>[],
  input: FavoritesDownloadInput<S>,
): FavoritesDownload<S> => {
  const listed = entries.map((entry): FavoritesDownloadEntry<S | YtSong> =>
    entry.source === "library" && entry.track.path === null
      ? { source: "stream", song: missingStandIn(entry.track.id) }
      : entry,
  );
  const view = ytPlaylistDownload<S | YtSong>(listed, {
    ...input,
    inLibrary: (song) => !isMissing(song) && input.inLibrary(song as S | UnsearchedSongJob),
  });
  const ytSongs = (requests: typeof view.toDownload) =>
    requests.filter(({ song }) => !isMissing(song)) as FavoritesDownload<S>["toDownload"];
  const tracks = (requests: typeof view.toDownload): number[] =>
    requests.flatMap(({ song }) => {
      const trackId = missingSongTrackId(song.videoId);
      return trackId === null ? [] : [trackId];
    });
  return {
    ...view,
    toDownload: ytSongs(view.toDownload),
    toRetry: ytSongs(view.toRetry),
    missingToDownload: tracks(view.toDownload),
    missingToRetry: tracks(view.toRetry),
    downloaded: false,
  };
};

/** The Favorites screen's download button: its first entry, or null (hidden). */
export const favoritesDownloadButton = (
  view: FavoritesDownload,
  language: AppLanguage = "en",
): YtListDownloadButtonState<YtPlaylistDownloadAction> | null =>
  ytPlaylistDownloadButton(view, language);

/**
 * Whether Favorites has anything to download (Core's `downloadSlot`'s `downloadable`): a starred
 * Library song without its file, or a favorite without a file that isn't unavailable.
 */
export const favoritesDownloadable = (
  entries: readonly FavoritesDownloadEntry<YtSong>[],
): boolean =>
  entries.some((entry) =>
    entry.source === "library" ? entry.track.path === null : entry.source !== "unavailable",
  );

/** The Favorites download entries in its Library entry's menu: its entries, none when there are none. */
export const favoritesMenuDownloads = (
  view: FavoritesDownload,
): readonly YtPlaylistDownloadAction[] => view.actions;
