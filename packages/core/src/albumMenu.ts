/**
 * One album menu, whatever the album was read from (spec #2577): a Library album and a streamed
 * (YT Music) one list the same entries in the same order. Only what depends on the source
 * differs: a streamed album's Download, a Library album's Download Missing Songs or Cancel
 * Download, and Fix Songs, which works on the Library's files. Either offers Remove Downloads once
 * all of it is downloaded. The menu is planned from the album's facts alone; the app wires each
 * entry to what it does and lays it out (`menuLayout`).
 * An artist menu can follow the same shape: its facts in, its entries out.
 */

import { missingSongsDownloadActions } from "./missingSongDownload.ts";
import type { YtDownloadStatus } from "./ytDownloads.ts";
import type { YtAlbumDownloadAction } from "./ytSongsDownload.ts";

/** A Library album's download entries for its missing songs (as Settings' Download All's). */
export type LibraryAlbumDownloadAction = "downloadMissingSongs" | "retryFailed" | "cancelDownload";

/** Where the album's songs come from, and what only that source offers. */
export type AlbumMenuSource =
  | {
      readonly kind: "library";
      /** Its missing songs, each as where its download is (null when never asked for). */
      readonly missingSongs: readonly (YtDownloadStatus | null)[];
      /** Fix Songs has something to do: online lookups are on and a file lacks something. */
      readonly fixSongs: boolean;
    }
  | {
      readonly kind: "stream";
      /** Its download entries, where its songs' download stands (Core's `ytAlbumDownloadView`). */
      readonly download: readonly YtAlbumDownloadAction[];
    };

/** What an album's menu is planned from. [L] is where its Go to Artist leads. */
export interface AlbumMenuFacts<L> {
  readonly source: AlbumMenuSource;
  /**
   * Its songs' downloads while they're on their way (its download group, #1475): running offers
   * Pause Downloads, paused Resume Downloads; none otherwise, or while everything is paused.
   */
  readonly downloads?: "running" | "paused" | null | undefined;
  /** All of it is downloaded (`removeDownloads.ts`): it offers Remove Downloads. */
  readonly allDownloaded?: boolean | undefined;
  /** Where Go to Artist leads; none on its artist's own page, or with no artist known. */
  readonly artists?: L | undefined;
  /** YT Music is on: Magic Queue grows from the album. */
  readonly ytMusic: boolean;
  /** The menu opened from a list that can select: it offers Select. */
  readonly selectable?: boolean | undefined;
}

/** One entry of an album's menu. */
export type AlbumMenuAction =
  | "playNext"
  | "addToQueue"
  | "magicQueue"
  | "addToPlaylist"
  | LibraryAlbumDownloadAction
  | YtAlbumDownloadAction
  | "pauseDownloads"
  | "resumeDownloads"
  | "removeDownloads"
  | "goToArtist"
  | "fixSongs"
  | "select";

export type AlbumMenuEntry<L> =
  | { readonly action: Exclude<AlbumMenuAction, "goToArtist"> }
  | { readonly action: "goToArtist"; readonly artists: L };

const LIBRARY_DOWNLOADS = {
  downloadAll: "downloadMissingSongs",
  retryFailed: "retryFailed",
  cancel: "cancelDownload",
} as const;

/**
 * An album's menu entries, in order: Play Next, Add to Queue, Magic Queue (YT Music on), Add to
 * Playlist, its source's download entries then Pause or Resume Downloads (Remove Downloads once
 * all of it is downloaded and none of those show), Go to Artist, Fix Songs
 * (a Library album's), Select. Play and Shuffle are the layout's, as for every collection.
 */
export const albumMenu = <L>({
  source,
  downloads = null,
  allDownloaded = false,
  artists,
  ytMusic,
  selectable = false,
}: AlbumMenuFacts<L>): AlbumMenuEntry<L>[] => {
  const download: readonly (LibraryAlbumDownloadAction | YtAlbumDownloadAction)[] =
    source.kind === "stream"
      ? source.download
      : missingSongsDownloadActions(source.missingSongs).map((action) => LIBRARY_DOWNLOADS[action]);
  return [
    { action: "playNext" },
    { action: "addToQueue" },
    ...(ytMusic ? [{ action: "magicQueue" } as const] : []),
    { action: "addToPlaylist" },
    ...download.map((action) => ({ action })),
    ...(downloads === null
      ? []
      : [{ action: downloads === "paused" ? "resumeDownloads" : "pauseDownloads" } as const]),
    ...(allDownloaded && download.length === 0 && downloads === null
      ? [{ action: "removeDownloads" } as const]
      : []),
    ...(artists === undefined ? [] : [{ action: "goToArtist", artists } as const]),
    ...(source.kind === "library" && source.fixSongs ? [{ action: "fixSongs" } as const] : []),
    ...(selectable ? [{ action: "select" } as const] : []),
  ];
};
