import {
  downloadGroupKey,
  listDuration,
  playlistMenu,
  RADIUS,
  type Catalogue,
  type DownloadOrigin,
  type MixedSong,
} from "@wave/core";
import { useMemo } from "react";

import { Artwork } from "@/catalog/Artwork";
import { CELL } from "@/catalog/grid";
import { PlaylistHead } from "@/catalog/PlaylistHead";
import type { SongRow } from "@wave/client";
import { openAddToPlaylist } from "@/library/PlaylistSheets";
import { songCount } from "@/library/TrackList";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { MenuChoices, type MenuChoice } from "@/overlay/MenuChoices";
import { menuSheet } from "@/overlay/menuSheet";
import { openOverlay } from "@/overlay/overlay";
import { playDiscoverSongs, queueDiscoverSongs } from "@/playback/actions";
import { startMagicQueue } from "@/playback/MagicQueue";
import { runMagicQueueStart } from "@/playback/magicQueueStart";
import { ytMusicEnabled } from "@/settings/ytMusic";

import {
  DownloadProgressLine,
  toggleDownloadGroup,
  useDownloadGroupState,
} from "./DownloadGroupControls";
import { useInLibraryBetweenFrames } from "./libraryFinder";
import type { YtListHead } from "./routes";
import { runYtPlaylistDownloadAction, useYtPlaylistDownload } from "./YtDownloads";
import { useYtPlaylistDownloadButton } from "./YtSongList";

type Song = MixedSong<NativeYtSong, SongRow>;

/** A YT Music playlist's downloads, grouped by its own id (Settings › Downloads names it). */
const ytPlaylistOrigin = (id: string, title: string): DownloadOrigin => ({
  kind: "playlist",
  id,
  name: title,
});

const totalMinutes = (songs: readonly Song[], strings: Catalogue): string | null =>
  listDuration(
    songs.reduce(
      (total, song) =>
        total + ((song.source === "library" ? song.track.durationMs : song.song.durationMs) ?? 0),
      0,
    ),
    strings.library,
  );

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
  songs,
  play,
}: {
  id: string;
  head: YtListHead | undefined;
  loading: boolean;
  /** Its songs read so far, the Library's files for those it has. */
  songs: readonly Song[];
  play: (shuffle: boolean) => void;
}) {
  const { strings } = useLocalisation();
  const title = head?.title;
  const origin = useMemo(
    () => (title === undefined ? null : ytPlaylistOrigin(id, title)),
    [id, title],
  );
  const download = useYtPlaylistDownloadButton(songs, origin);
  const furniture = loading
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
  readonly songs: readonly Song[];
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
  const { strings } = useLocalisation();
  const { id, head, songs, origin } = playlist;
  const { inLibrary } = useInLibraryBetweenFrames(songs);
  const group = downloadGroupKey(origin);
  const download = useYtPlaylistDownload(songs, inLibrary, group);
  const downloads = useDownloadGroupState(group, download.line !== null);
  const context = { kind: "ytPlaylist", id } as const;
  const closing = (action: () => void) => () => {
    close();
    action();
  };
  const label = (key: keyof typeof strings.itemActions.labels) => strings.itemActions.labels[key];
  const planned = playlistMenu({
    source: { kind: "stream", download: download.actions },
    downloads,
    ytMusic: ytMusicEnabled(),
  });
  const entries = planned.flatMap((entry): MenuChoice[] => {
    switch (entry.action) {
      case "playNext":
      case "addToQueue": {
        const where = entry.action;
        return [
          {
            action: where,
            label: label(where),
            onPress: closing(() => void queueDiscoverSongs(songs, where)),
          },
        ];
      }
      case "magicQueue":
        return [
          {
            action: entry.action,
            label: label(entry.action),
            onPress: closing(() =>
              runMagicQueueStart(
                startMagicQueue(
                  { kind: "list", id, title: head.title },
                  songs.flatMap((song) => (song.source === "library" ? [song.track] : [])),
                  songs.flatMap((song) => (song.source === "stream" ? [song.song] : [])),
                ),
              ),
            ),
          },
        ];
      case "addToPlaylist":
        return [
          {
            action: entry.action,
            label: label(entry.action),
            onPress: closing(() =>
              openAddToPlaylist({
                title: head.title,
                songs: () =>
                  Promise.resolve(
                    songs.map((song) =>
                      song.source === "library"
                        ? { source: "library" as const, trackId: song.track.id }
                        : { source: "stream" as const, song: song.song },
                    ),
                  ),
              }),
            ),
          },
        ];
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
      case "pauseDownloads":
      case "resumeDownloads": {
        const resume = entry.action === "resumeDownloads";
        return [
          {
            action: entry.action,
            label: label(entry.action),
            onPress: closing(() => toggleDownloadGroup(group, resume)),
          },
        ];
      }
      // A playlist Wave owns alone: one it doesn't isn't renamed, shared, fixed or deleted.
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
    play: {
      run: (shuffle) => {
        close();
        void playDiscoverSongs(songs, undefined, context, { shuffle });
      },
      shuffleLabel: currentLocalisation().strings.itemActions.playLabels.shuffle,
    },
  });
  return (
    <>
      <CardHeading>
        <Artwork uri={head.artworkUrl ?? undefined} size={CELL * 5} radius={RADIUS.row} />
        <CardHeadingLines title={head.title} subtitle={head.line === "" ? undefined : head.line} />
      </CardHeading>
      <MenuChoices {...sheet} />
    </>
  );
}
