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
  ytPlaylistDownloadView,
  type YtListDownloadButtonState,
  type YtPlaylistDownload,
  type YtPlaylistDownloadAction,
  type YtSongsDownloadRequests,
  type YtSongsDownloadView,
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
export interface FavoritesDownload<S extends YtSong = YtSong>
  extends YtPlaylistDownload, YtSongsDownloadRequests<S | UnsearchedSongJob> {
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

/** The favorites [entries] as the playlist decision takes them, starred missing songs among the YT Music ones. */
const listedFavorites = <S extends YtSong>(
  entries: readonly FavoritesDownloadEntry<S>[],
): FavoritesDownloadEntry<S | YtSong>[] =>
  entries.map((entry) =>
    entry.source === "library" && entry.track.path === null
      ? { source: "stream", song: missingStandIn(entry.track.id) }
      : entry,
  );

/** [inLibrary] over those entries: the Library never has a missing song. */
const favoriteInLibrary =
  <S extends YtSong>(inLibrary: FavoritesDownloadInput<S>["inLibrary"]) =>
  (song: S | YtSong | UnsearchedSongJob): boolean =>
    !isMissing(song) && inLibrary(song as S | UnsearchedSongJob);

/**
 * Where downloading [entries], the Favorites list, stands, as its screen shows it: the playlist
 * decision over its favorites without a file and its starred missing songs together, one
 * progress line and one Cancel for both.
 */
export const favoritesDownloadView = <S extends YtSong>(
  entries: readonly FavoritesDownloadEntry<S>[],
  inLibrary: FavoritesDownloadInput<S>["inLibrary"],
): YtSongsDownloadView<YtPlaylistDownloadAction> => {
  const view = ytPlaylistDownloadView<S | YtSong>(
    listedFavorites(entries),
    favoriteInLibrary(inLibrary),
  );
  return (jobs, shown) => ({ ...view(jobs, shown), downloaded: false });
};

/**
 * `favoritesDownloadView` and what acting on it does: Download and Retry Failed split into the
 * YT Music songs (`toDownload`, `toRetry`) and the missing songs' Tracks (`missingToDownload`,
 * `missingToRetry`).
 */
export const favoritesDownload = <S extends YtSong>(
  entries: readonly FavoritesDownloadEntry<S>[],
  input: FavoritesDownloadInput<S>,
): FavoritesDownload<S> => {
  const view = ytPlaylistDownload<S | YtSong>(listedFavorites(entries), {
    ...input,
    inLibrary: favoriteInLibrary(input.inLibrary),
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
  view: YtPlaylistDownload,
  language: AppLanguage = "en",
): YtListDownloadButtonState<YtPlaylistDownloadAction> | null =>
  ytPlaylistDownloadButton(view, language);
