/**
 * Each playlist's long-press menu in the native Playlists list (#2252), planned for every row
 * ahead of any hold so the Activity's native host (#2251) opens it on the UI thread: Play and
 * Shuffle, Core's entries for one playlist, its download entries (Core's `downloadSlot`, from
 * facts the list keeps for every playlist), its Graveyard, then Select, in the React menu's order
 * (Core's `orderMenuEntries`). [runPlaylistRowMenu] runs a chosen entry as the React menu would.
 */
import type { ArtistRow, PlaylistRow } from "@wave/client";
import {
  downloadGroupKey,
  downloadSlot,
  itemActions,
  nativeMenuRows,
  orderMenuEntries,
  playlistDownloadOrigin,
  type AppLanguage,
  type Catalogue,
  type NativeMenuEntry,
  type NativeMenuRow,
  type YtPlaylistDownloadAction,
} from "@wave/core";

import type { CollaborativePlaylist } from "@wave/client/db/collaborations";
import { router } from "@/lib/timingRouter";
import { playlistQuery } from "@/library/hooks";
import { removeListDownloads } from "@/library/removeListDownloads";
import { libraryQueryResult } from "@/library/sharedQueries";
import type { ActionItems } from "@/playback/actionTargets";
import { itemActionPress } from "@/playback/itemActions";
import { playTarget } from "@/playback/playTarget";
import { toggleDownloadGroup } from "@/ytmusic/DownloadGroupControls";
import { knownLibraryFinder } from "@/ytmusic/libraryFinder";
import { runYtPlaylistDownloadAction } from "@/ytmusic/YtDownloads";

/** What a playlist's menu opens from, kept by the list for every playlist (none: all false). */
export interface PlaylistRowFacts {
  readonly graveyard: boolean;
  readonly downloadable: boolean;
  readonly allDownloaded: boolean;
}

/** What every playlist's menu is planned under. */
export interface PlaylistMenuContext {
  readonly here: string;
  readonly language: AppLanguage;
  readonly strings: Catalogue;
  readonly onlineLookups: boolean;
  readonly ytMusic: boolean;
  readonly collaborations: ReadonlyMap<number, CollaborativePlaylist>;
  /** Download groups with songs on their way (Core's `downloadGroupControls`). */
  readonly onItsWay: (group: string) => boolean;
  /** The playlists pinned to the top of the list. */
  readonly pinned: readonly number[];
  /** Download groups their owner paused. */
  readonly paused: ReadonlySet<string>;
}

const DOWNLOAD_ACTIONS: ReadonlySet<string> = new Set<YtPlaylistDownloadAction>([
  "downloadPlaylist",
  "cancelPlaylistDownload",
  "retryFailed",
]);

const planOf = (playlist: PlaylistRow, context: PlaylistMenuContext) => {
  const collaboration = context.collaborations.get(playlist.id);
  return itemActions<ArtistRow>({
    kind: "playlist",
    items: [
      {
        hasImage: playlist.hasImage,
        pinned: context.pinned.includes(playlist.id),
        // Its songs are read only once a menu opens (#1644): Fix Songs waits in its place.
        songsUnread: true,
        ...(collaboration === undefined
          ? {}
          : { collaboration: collaboration.owned ? ("owner" as const) : ("member" as const) }),
      },
    ],
    surface: "menu",
    selectable: true,
    onlineLookups: context.onlineLookups,
    ytMusic: context.ytMusic,
    here: context.here,
  });
};

/** [playlist]'s menu entries, in its sheet's order. */
export const playlistRowMenuEntries = (
  playlist: PlaylistRow,
  facts: PlaylistRowFacts | undefined,
  context: PlaylistMenuContext,
): readonly NativeMenuEntry[] => {
  const { strings } = context;
  const origin = playlistDownloadOrigin(playlist);
  const group = origin === null ? null : downloadGroupKey(origin);
  const onItsWay = group !== null && context.onItsWay(group);
  const paused = group !== null && context.paused.has(group);
  const downloads = downloadSlot({
    downloadable: facts?.downloadable === true,
    allDownloaded: facts?.allDownloaded === true,
    onItsWay,
  }).map((action): NativeMenuEntry =>
    action === "pauseDownloads"
      ? paused
        ? { action: "resumeDownloads", label: strings.itemActions.labels.resumeDownloads }
        : { action: "pauseDownloads", label: strings.itemActions.labels.pauseDownloads }
      : action === "removeDownloads"
        ? { action, label: strings.itemActions.labels.removeDownloads }
        : { action, label: strings.downloads.playlistActions[action] },
  );
  const extras: NativeMenuEntry[] =
    facts?.graveyard === true ? [{ action: "graveyard", label: strings.playlists.graveyard }] : [];
  const planned = planOf(playlist, context).map(({ action }): NativeMenuEntry => ({
    action,
    waiting: action === "fixSongs",
  }));
  return [
    { action: "play" },
    { action: "shuffle" },
    ...orderMenuEntries(planned, downloads, extras),
  ];
};

/**
 * Shared rows for alike menus: most playlists' menus are the same few, so the list publishes
 * each once and its rows name it. Keyed by the entries' content.
 */
export const menuRowsCache = () => {
  const cache = new Map<string, readonly NativeMenuRow[]>();
  return (entries: readonly NativeMenuEntry[], language: AppLanguage): readonly NativeMenuRow[] => {
    const key =
      language +
      "\u0003" +
      entries
        .map((entry) => `${entry.action}\u0001${entry.label ?? ""}\u0001${+!!entry.waiting}`)
        .join("\u0002");
    let rows = cache.get(key);
    if (rows === undefined) {
      rows = nativeMenuRows(entries, language);
      cache.set(key, rows);
    }
    return rows;
  };
};

/** Runs [action] of [playlist]'s menu, as the React menu runs it. Move Up and Down are the list's. */
export const runPlaylistRowMenu = (
  playlist: PlaylistRow,
  action: string,
  context: PlaylistMenuContext,
  onSelect: () => void,
): void => {
  const target: ActionItems = { kind: "playlist", items: [playlist] };
  if (action === "play" || action === "shuffle") return playTarget(target, action === "shuffle");
  if (action === "select") return onSelect();
  if (action === "graveyard") {
    router.push({
      pathname: "/library/playlist-graveyard/[id]",
      params: { id: String(playlist.id) },
    });
    return;
  }
  const origin = playlistDownloadOrigin(playlist);
  if (action === "pauseDownloads" || action === "resumeDownloads") {
    if (origin !== null)
      toggleDownloadGroup(downloadGroupKey(origin), action === "resumeDownloads");
    return;
  }
  if (action === "removeDownloads") {
    void removeListDownloads({ kind: "playlist", id: playlist.id }, "playlist");
    return;
  }
  if (DOWNLOAD_ACTIONS.has(action)) {
    // Its entries are read at the tap, as the React menu reads them after its first frame.
    void libraryQueryResult(playlistQuery(playlist.id)).then((detail) => {
      const find = knownLibraryFinder();
      runYtPlaylistDownloadAction(
        action as YtPlaylistDownloadAction,
        detail?.items ?? [],
        (song) => find === null || find(song) !== null,
        origin,
      );
    });
    return;
  }
  const entry = planOf(playlist, context).find((each) => each.action === action);
  if (entry === undefined) return;
  itemActionPress({
    target,
    surface: "menu",
    finish: () => {},
    onSelect,
    here: context.here,
    find: () => null,
    collaborations: context.collaborations,
  })(entry)();
};
