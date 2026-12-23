import {
  downloadGroupKey,
  playlistMenu,
  ytPlaylistMenuDownloads,
  RADIUS,
  type DownloadOrigin,
  type MixedSong,
} from "@wave/core";
import { useMemo } from "react";

import { Artwork } from "@/catalog/Artwork";
import { CELL } from "@/catalog/grid";
import { PlaylistHead } from "@/catalog/PlaylistHead";
import type { SongRow } from "@wave/client";
import { songCount } from "@/library/TrackList";
import { useLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { MenuChoices, type MenuChoice } from "@/overlay/MenuChoices";
import { menuSheet } from "@/overlay/menuSheet";
import { openOverlay } from "@/overlay/overlay";
import { playDiscoverSongs } from "@/playback/actions";
import { ytMusicEnabled } from "@/settings/ytMusic";

import { DownloadProgressLine, useDownloadGroupState } from "./DownloadGroupControls";
import { useInLibraryBetweenFrames } from "./libraryFinder";
import type { YtListHead } from "./routes";
import { useStreamedMenu, useStreamedRemoval } from "./useStreamedMenu";
import { runYtPlaylistDownloadAction, useYtPlaylistDownload } from "./YtDownloads";
import { totalMinutes, useYtPlaylistDownloadButton } from "./YtSongList";

/** A YT Music playlist's song: the Library's file when it has it, else streamed. */
export type YtPlaylistSong = MixedSong<NativeYtSong, SongRow>;

/** A YT Music playlist's downloads, grouped by its own id (Settings › Downloads names it). */
const ytPlaylistOrigin = (id: string, title: string): DownloadOrigin => ({
  kind: "playlist",
  id,
  name: title,
});

const NO_SONGS: readonly YtPlaylistSong[] = [];

/**
 * A YT Music playlist's head: the Playlist page's head every playlist has (`PlaylistHead`),
 * filled by YouTube Music. It shows its artwork and who made it; its ⋯ offers what a playlist
 * Wave doesn't own allows (Core's `playlistMenu`), Download Playlist included, and its
 * download's progress shows under its count and length. While the page loads it keeps what the
 * tapped cover knew ([head]).
 */
export function YtPlaylistHead({
  id,
  head,
  loading,
  songs: read,
  play,
}: {
  readonly id: string;
  /** What the tapped cover or the page knows of it. */
  readonly head: YtListHead | undefined;
  readonly loading: boolean;
  /** Its songs, the pages read so far; null while none is read (loading, or it couldn't be). */
  readonly songs: readonly YtPlaylistSong[] | null;
  readonly play: (shuffle: boolean) => void;
}) {
  const songs = read ?? NO_SONGS;
  const { strings } = useLocalisation();
  const title = head?.title;
  const origin = useMemo(
    () => (title === undefined ? null : ytPlaylistOrigin(id, title)),
    [id, title],
  );
  const download = useYtPlaylistDownloadButton(songs, origin);
  const furniture =
    read === null
      ? null
      : [songCount(songs.length, strings), totalMinutes(songs, strings)]
          .filter((part) => part !== null)
          .join(" · ");
  return (
    <PlaylistHead
      model={{
        cover: head === undefined ? undefined : { kind: "artwork", url: head.artworkUrl },
        title,
        maker: head?.line,
        furniture,
        onMenu:
          head === undefined || origin === null || songs.length === 0
            ? null
            : () => openYtPlaylistActions({ id, head, songs, origin }),
        status: <DownloadProgressLine download={download} />,
        play: songs.length === 0 ? null : play,
        loading,
      }}
    />
  );
}

interface YtPlaylistTarget {
  readonly id: string;
  readonly head: YtListHead;
  readonly songs: readonly YtPlaylistSong[];
  readonly origin: DownloadOrigin;
}

/** Opens a YT Music playlist's ⋯ menu next to what was pressed, with the songs its page read. */
const openYtPlaylistActions = (playlist: YtPlaylistTarget): void => {
  const anchor = pressedRect();
  openOverlay({
    label: playlist.head.title,
    anchor,
    sheet: true,
    render: (close) => <YtPlaylistActionsMenu playlist={playlist} close={close} />,
  });
};

/** The menu's sheet: the playlist, then the entries a playlist Wave doesn't own offers. */
function YtPlaylistActionsMenu({
  playlist,
  close,
}: {
  playlist: YtPlaylistTarget;
  close: () => void;
}) {
  const { id, head, songs, origin } = playlist;
  const { inLibrary, loaded } = useInLibraryBetweenFrames(songs);
  const group = downloadGroupKey(origin);
  const download = useYtPlaylistDownload(songs, inLibrary, group);
  const downloads = useDownloadGroupState(group, download.line !== null);
  const context = { kind: "ytPlaylist", id } as const;
  const seed = { kind: "list", id, title: head.title } as const;
  const menu = useStreamedMenu(seed, songs, close);
  const { strings, closing } = menu;
  const removal = useStreamedRemoval(
    "ytPlaylist",
    songs,
    strings.itemActions.labels.removeDownloads,
    close,
  );
  const planned = playlistMenu({
    source: {
      kind: "stream",
      download: ytPlaylistMenuDownloads(download, loaded, removal !== null),
    },
    downloads,
    ytMusic: ytMusicEnabled(),
  });
  const entries = planned.flatMap((entry): MenuChoice[] => {
    switch (entry.action) {
      case "playNext":
      case "addToQueue":
      case "magicQueue":
      case "addToPlaylist":
        return [menu.songsChoice(entry.action)];
      case "downloadPlaylist":
      case "retryFailed":
      case "cancelPlaylistDownload": {
        const action = entry.action;
        return [
          {
            action,
            label: strings.downloads.playlistActions[action],
            onPress: closing(() => runYtPlaylistDownloadAction(action, songs, inLibrary, origin)),
          },
        ];
      }
      case "removeDownloads":
        return removal === null ? [] : [removal];
      case "pauseDownloads":
      case "resumeDownloads":
        return [menu.downloadsChoice(entry.action, group)];
      // A playlist Wave owns alone: one it doesn't isn't pinned, renamed, shared, fixed or deleted.
      case "pinPlaylist":
      case "unpinPlaylist":
      case "renamePlaylist":
      case "share":
      case "collaboration":
      case "makeCollaborative":
      case "fixSongs":
      case "leavePlaylist":
      case "deletePlaylist":
      case "select":
        return [];
    }
  });
  const sheet = menuSheet("playlist", entries, {
    play: menu.play((shuffle) => void playDiscoverSongs(songs, undefined, context, { shuffle })),
  });
  return (
    <>
      <CardHeading>
        <Artwork uri={head.artworkUrl ?? undefined} size={CELL * 5} radius={RADIUS.row} />
        <CardHeadingLines
          verbatim
          title={head.title}
          subtitle={head.line === "" ? undefined : head.line}
        />
      </CardHeading>
      <MenuChoices {...sheet} />
    </>
  );
}
