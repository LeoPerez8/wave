/**
 * One playlist menu, whatever the playlist was read from (spec #2577): a playlist Wave owns (a
 * Library playlist) and a YT Music playlist it doesn't list the same entries in the same order.
 * What the playlist allows decides the rest: only an owned playlist is renamed, shared, made
 * collaborative, fixed or deleted; a YT Music playlist offers its download entries. An owned
 * playlist's download entries wait in the menu's reserved slot (`downloadSlot`), placed after
 * Add to Playlist and its pin by `orderMenuEntries`, since its menu opens before its entries are
 * read.
 */

import { playlistAbilities } from "./playlistAbilities.ts";
import type { YtPlaylistDownloadAction } from "./ytSongsDownload.ts";

/** Where the playlist comes from, and what only that source allows. */
export type PlaylistMenuSource =
  | {
      readonly kind: "owned";
      /** Its collaboration, as the signed-in account takes part in it; none when it has none. */
      readonly collaboration: "owner" | "member" | undefined;
      /** Fix Songs has something to do: online lookups are on and a song needs it. */
      readonly fixSongs: boolean;
      /** Whether it's pinned to the top of the Playlists list; none where that list has no pins. */
      readonly pinned?: boolean | undefined;
    }
  | {
      readonly kind: "stream";
      /** Its download entries, where its songs' download stands (`ytPlaylistMenuDownloads`). */
      readonly download: readonly (YtPlaylistDownloadAction | "removeDownloads")[];
    };

/** What a playlist's menu is planned from. */
export interface PlaylistMenuFacts {
  readonly source: PlaylistMenuSource;
  /** Its songs' downloads while they're on their way: running offers Pause, paused Resume. */
  readonly downloads?: "running" | "paused" | null | undefined;
  /** YT Music is on: Magic Queue grows from the playlist. */
  readonly ytMusic: boolean;
  /** The menu opened from a list that can select: it offers Select. */
  readonly selectable?: boolean | undefined;
}

/** One entry of a playlist's menu. */
export type PlaylistMenuAction =
  | "playNext"
  | "addToQueue"
  | "magicQueue"
  | "addToPlaylist"
  | "pinPlaylist"
  | "unpinPlaylist"
  | YtPlaylistDownloadAction
  | "removeDownloads"
  | "pauseDownloads"
  | "resumeDownloads"
  | "renamePlaylist"
  | "share"
  | "collaboration"
  | "makeCollaborative"
  | "fixSongs"
  | "leavePlaylist"
  | "deletePlaylist"
  | "select";

export interface PlaylistMenuEntry {
  readonly action: PlaylistMenuAction;
}

/**
 * A playlist's menu entries, in order: Play Next, Add to Queue, Magic Queue (YT Music on), Add to
 * Playlist; a YT Music playlist's Pause or Resume Downloads then its download entries; an owned
 * playlist's Pin to Top or Unpin (where it's in a list with pins), Rename Playlist, Share, its Collaboration (or Make Collaborative), Fix Songs, then
 * Leave Playlist (a member's) or Delete Playlist; Select. Play and Shuffle are the layout's.
 */
export const playlistMenu = ({
  source,
  downloads = null,
  ytMusic,
  selectable = false,
}: PlaylistMenuFacts): PlaylistMenuEntry[] => {
  const { collaboration } = playlistAbilities(
    source.kind === "stream"
      ? "notOwned"
      : source.collaboration === undefined
        ? "owned"
        : "collaborative",
  );
  const own: PlaylistMenuEntry[] =
    source.kind === "owned"
      ? [
          ...(source.pinned === undefined
            ? []
            : [{ action: source.pinned ? "unpinPlaylist" : "pinPlaylist" } as const]),
          { action: "renamePlaylist" },
          // Shared as a playlist on another service, from its menu alone (#483).
          { action: "share" },
          { action: collaboration === "start" ? "makeCollaborative" : "collaboration" },
          ...(source.fixSongs ? [{ action: "fixSongs" } as const] : []),
          { action: source.collaboration === "member" ? "leavePlaylist" : "deletePlaylist" },
        ]
      : [
          ...(downloads === null
            ? []
            : [{ action: downloads === "paused" ? "resumeDownloads" : "pauseDownloads" } as const]),
          ...source.download.map((action) => ({ action })),
        ];
  return [
    { action: "playNext" },
    { action: "addToQueue" },
    ...(ytMusic ? [{ action: "magicQueue" } as const] : []),
    { action: "addToPlaylist" },
    ...own,
    ...(selectable ? [{ action: "select" } as const] : []),
  ];
};
