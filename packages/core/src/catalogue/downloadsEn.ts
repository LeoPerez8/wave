import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";

const n = (count: number): string => formatNumber("en", count);
const songs = (count: number): string =>
  plural("en", count, { one: `${n(count)} song`, other: `${n(count)} songs` });

/**
 * A YT Music album's or playlist's Download (`ytSongsDownload`), Settings ›
 * Downloads' groups (`downloadingList`) and the quality replacement offers
 * (`qualityDowngradeOffer`).
 */
export const downloadsEn = {
  /** An album's long-press menu entries. */
  albumActions: {
    downloadAlbum: "Download Album",
    retryFailed: "Retry Failed",
    cancelAlbumDownload: "Cancel Album Download",
  },
  /** A playlist's long-press menu entries. */
  playlistActions: {
    downloadPlaylist: "Download Playlist",
    retryFailed: "Retry Failed",
    cancelPlaylistDownload: "Cancel Playlist Download",
  },
  /** The Favorites screen's Download, as its button names it. */
  favoritesActions: {
    downloadPlaylist: "Download Favorites",
    retryFailed: "Retry Failed",
    cancelPlaylistDownload: "Cancel Favorites Download",
  },
  /** The same entries as the page's button beside Play and Shuffle, where room is short. */
  buttons: {
    download: "Download",
    retryFailed: "Retry Failed",
    cancel: "Cancel",
  },
  /** The page's button once every song of the list is downloaded; a tap only says so. */
  downloaded: "Downloaded",
  /** The page head's progress line. */
  progress: (saved: number, total: number): string => `Downloading · ${saved} of ${total}`,
  /** The same line while the list's downloads are paused (#1475). */
  pausedProgress: (saved: number, total: number): string => `Paused · ${saved} of ${total}`,
  /** The group of songs asked for on their own. */
  songsGroup: "Songs",
  songsLeft: (count: number): string => `${songs(count)} left`,
  /** A paused group's header, with no run to count it. */
  pausedSongsLeft: (count: number): string => `Paused · ${songs(count)} left`,
  /** The groups replacement runs wait in, by direction. */
  qualityGroups: {
    upgrade: "Quality upgrade",
    downgrade: "Free up space",
  },
  /** A storage size's units (`formatStorageSize`). */
  megabytes: (size: string): string => `${size} MB`,
  gigabytes: (size: string): string => `${size} GB`,
  /** The replacement offers' card and Settings › Downloads' row. */
  quality: {
    downgradeTitle: (size: string, count: number): string =>
      `Free about ${size} by replacing ${songs(count)} with YouTube Music copies?`,
    downgradeRow: (count: number): string => `Free up space: replace ${songs(count)}`,
    downgradeEstimate: (size: string): string => `Frees about ${size}`,
    copies: (kbps: number, exact: boolean): string =>
      `YouTube Music's copies are AAC at ${exact ? "" : "about "}${kbps} kbps.`,
    mobileData: (size: string): string =>
      `It downloads about ${size}, and the phone isn't on Wi-Fi.`,
    replace: "Replace",
    notNow: "Not now",
  },
  /** Settings › Downloads' run panel: Pause or Resume every download, and Cancel All with its question. */
  run: {
    pause: "Pause",
    resume: "Resume",
    cancelAll: "Cancel All",
    cancelAllTitle: (count: number): string =>
      `Cancel ${n(count)} ${plural("en", count, { one: "download", other: "downloads" })}?`,
    cancelAllMessage: "Songs already downloaded stay, and failed songs stay in the failed list.",
    keepDownloading: "Keep Downloading",
    /** One playlist's, album's or other group's Cancel (#1475), asking with `cancelAllTitle`. */
    cancelGroup: "Cancel Downloads",
    cancelGroupMessage: "Songs already downloaded stay.",
    /** The toast with Undo after Cancel All or a group's Cancel. */
    cancelled: (count: number): string =>
      plural("en", count, {
        one: `${n(count)} download cancelled`,
        other: `${n(count)} downloads cancelled`,
      }),
    /** The toast with Undo after failed downloads are cleared: all, a reason's or one. */
    failedCleared: (count: number): string =>
      plural("en", count, {
        one: `${n(count)} failed download cleared`,
        other: `${n(count)} failed downloads cleared`,
      }),
    /** An Undo of either that the journal couldn't do. */
    couldntRestore: "Couldn't bring back the downloads",
    couldntRestoreMessage: "Download the songs again.",
  },
};
