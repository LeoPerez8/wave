import { RADIUS } from "@wave/core";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import {
  albumMenu,
  discoverSongs,
  downloadGroupKey,
  orderMenuEntries,
  streamedArtistLink,
  ytAlbumSongs,
  type StreamedArtistLink,
} from "@wave/core";
import * as Result from "effect/Result";

import { followStreamedArtistLink } from "@/library/ArtistChoice";
import { openAddToPlaylist } from "@/library/PlaylistSheets";
import { Artwork } from "@/catalog/Artwork";
import { CELL } from "@/catalog/grid";
import type { ArtistRow } from "@wave/client";
import { pressedMenuAllowed, pressedRect } from "@/motion/pressedRect";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { showMessage } from "@/overlay/alert";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { MenuChoices, type MenuChoice } from "@/overlay/MenuChoices";
import { menuSheet } from "@/overlay/menuSheet";
import { followUp, openOverlay } from "@/overlay/overlay";
import { playDiscoverSongs, queueDiscoverSongs } from "@/playback/actions";
import { startMagicQueue } from "@/playback/MagicQueue";
import { runMagicQueueStart } from "@/playback/magicQueueStart";
import { beginTiming } from "@/lib/timing";
import { ytMusicEnabled } from "@/settings/ytMusic";
import type { MenuOptions } from "@/playback/ActionsMenu";

import { askYtMusic } from "./askYtMusic";
import { toggleDownloadGroup, useDownloadGroupState } from "./DownloadGroupControls";
import { useLibraryFinder, useLoadedInLibrary } from "./libraryFinder";
import type { YtListHead } from "./routes";
import { streamedArtistContextNow } from "./streamedArtist";
import { runYtDownloadAction, useYtAlbumDownload } from "./YtDownloads";

/** A YT Music album as its tile knows it: its page (`MPREb_…`) and what the tile shows. */
export interface YtAlbumTarget extends YtListHead {
  readonly browseId: string;
}

/**
 * Opens a YT Music album's long-press menu: the album menu every album has (Core's `albumMenu`,
 * as a Library album's `openAlbumActions`), its download entries a streamed album's (Download
 * Album, or Cancel Album Download while its songs are on their way, then Pause or Resume
 * Downloads, or Retry Failed after; Core's `ytAlbumDownload`). The album's page is read first
 * (once a session, see `readYtAlbum`), so the card opens with every entry it will have.
 */
export interface ReleaseMenuOptions extends MenuOptions {
  readonly releaseEntries?: readonly MenuChoice[];
}
export const openYtAlbumActions = (album: YtAlbumTarget, options: ReleaseMenuOptions = {}): void =>
  openFoundYtAlbumActions(album, () => Promise.resolve(album.browseId), options);

/** Why an album's page wasn't found: what the message says, or nothing to say. */
export type YtAlbumNotFound = { readonly title: string; readonly message: string } | null;

/**
 * Opens the menu of the YT Music album [head] once [find] gives its page's browse id, as
 * `openYtAlbumActions` does, next to what was pressed: a played album knows only its title and
 * artists until a search finds its page. When [find] finds nothing it shows its message, if any.
 */
export const openFoundYtAlbumActions = (
  head: YtListHead,
  find: () => Promise<string | YtAlbumNotFound>,
  { onSelect, releaseEntries }: ReleaseMenuOptions = {},
): void => {
  const anchor = pressedRect();
  const allowed = pressedMenuAllowed();
  void followUp(async () => {
    const found = await find();
    if (!allowed()) return;
    if (typeof found !== "string") {
      if (found !== null) await showMessage(found.title, found.message);
      return;
    }
    const album: YtAlbumTarget = { ...head, browseId: found };
    const result = await askYtMusic((ytMusic) => ytMusic.album(album.browseId));
    if (!allowed()) return;
    if (Result.isFailure(result)) {
      if (releaseEntries !== undefined) {
        openOverlay({
          label: album.title,
          anchor,
          sheet: true,
          render: (close) => (
            <YtAlbumReleaseMenu album={album} entries={releaseEntries} close={close} />
          ),
        });
        return;
      }
      await showMessage(
        album.title,
        result.failure.reason === "offline"
          ? currentLocalisation().strings.library.albumsNeedNetwork
          : currentLocalisation().strings.library.noAnswerTryLater,
      );
      return;
    }
    const songs = ytAlbumSongs(album.browseId, result.success);
    // Its artists open integrated, as a streamed song's do: kept as the menu opened with them.
    const artists = streamedArtistLink(result.success.artists, streamedArtistContextNow());
    openOverlay({
      label: album.title,
      anchor,
      sheet: true,
      render: (close) => (
        <YtAlbumActionsMenu
          album={album}
          songs={songs}
          artists={artists}
          close={close}
          onSelect={onSelect}
          releaseEntries={releaseEntries}
        />
      ),
    });
  });
};

/** The album, its heading, as its sheet names it. */
function YtAlbumHeading({ album }: { album: YtAlbumTarget }) {
  return (
    <CardHeading>
      <Artwork uri={album.artworkUrl ?? undefined} size={CELL * 5} radius={RADIUS.row} />
      <CardHeadingLines title={album.title} subtitle={album.line === "" ? undefined : album.line} />
    </CardHeading>
  );
}

/**
 * A new release's sheet when its album's page can't be read: the album, then only the release's
 * own [entries] (nothing to play without its songs), laid out as any sheet is (`menuSheet`).
 */
function YtAlbumReleaseMenu({
  album,
  entries,
  close,
}: {
  album: YtAlbumTarget;
  entries: readonly MenuChoice[];
  close: () => void;
}) {
  const sheet = menuSheet(
    "album",
    entries.map((entry) => ({
      ...entry,
      onPress: () => {
        close();
        entry.onPress();
      },
    })),
    { empty: true },
  );
  return (
    <>
      <YtAlbumHeading album={album} />
      <MenuChoices {...sheet} />
    </>
  );
}

/** The menu's sheet: the album, then its cards and entries. */
function YtAlbumActionsMenu({
  album,
  songs,
  artists,
  close,
  onSelect,
  releaseEntries,
}: {
  releaseEntries: readonly MenuChoice[] | undefined;
  album: YtAlbumTarget;
  songs: readonly NativeYtSong[];
  artists: StreamedArtistLink<ArtistRow> | undefined;
  close: () => void;
  onSelect: (() => void) | undefined;
}) {
  const { strings } = useLocalisation();
  const find = useLibraryFinder();
  const inLibrary = useLoadedInLibrary();
  const group = downloadGroupKey({ kind: "album", id: album.browseId, name: album.title });
  const download = useYtAlbumDownload(songs, inLibrary, group);
  const downloads = useDownloadGroupState(group, download.line !== null);
  // As its page plays them: the Library's files for the songs it has, the rest streamed.
  const listed = discoverSongs(songs, find);
  const context = { kind: "ytAlbum", id: album.browseId };
  const closing = (action: () => void) => () => {
    close();
    action();
  };
  const label = (key: keyof typeof strings.itemActions.labels) => strings.itemActions.labels[key];
  const planned = albumMenu({
    source: { kind: "stream", download: download.actions },
    downloads,
    artists: artists === undefined || artists.kind === "here" ? undefined : artists,
    ytMusic: ytMusicEnabled(),
    selectable: onSelect !== undefined,
  });
  const choices = planned.flatMap((entry): MenuChoice[] => {
    switch (entry.action) {
      case "playNext":
      case "addToQueue": {
        const where = entry.action;
        return [
          {
            action: where,
            label: label(where),
            onPress: closing(() => void queueDiscoverSongs(listed, where)),
          },
        ];
      }
      case "downloadAlbum":
      case "retryFailed":
      case "cancelAlbumDownload": {
        const action = entry.action;
        return [
          {
            action,
            label: strings.downloads.albumActions[action],
            onPress: closing(() =>
              runYtDownloadAction(action, songs, inLibrary, {
                kind: "album",
                id: album.browseId,
                name: album.title,
              }),
            ),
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
      case "magicQueue":
        return [
          {
            action: entry.action,
            label: label(entry.action),
            onPress: closing(() =>
              runMagicQueueStart(
                startMagicQueue(
                  { kind: "album", id: album.browseId, title: album.title },
                  listed.flatMap((song) => (song.source === "library" ? [song.track] : [])),
                  listed.flatMap((song) => (song.source === "stream" ? [song.song] : [])),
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
                title: album.title,
                songs: () =>
                  Promise.resolve(
                    listed.map((song) =>
                      song.source === "library"
                        ? { source: "library" as const, trackId: song.track.id }
                        : { source: "stream" as const, song: song.song },
                    ),
                  ),
              }),
            ),
          },
        ];
      case "goToArtist": {
        const { artists: link } = entry;
        return [
          {
            action: entry.action,
            label: label(entry.action),
            onPress: closing(() => {
              beginTiming("goToArtist", "Artist");
              followStreamedArtistLink(link);
            }),
          },
        ];
      }
      case "select":
        // Select only checks the album: its songs are read when a bar action runs.
        return [
          {
            action: entry.action,
            label: label(entry.action),
            onPress: closing(() => onSelect?.()),
          },
        ];
      // A Library album's alone: a streamed album has no missing songs or files to fix.
      case "downloadMissingSongs":
      case "cancelDownload":
      case "fixSongs":
        return [];
    }
  });
  // A new release's own entries (its Go to Artist, Hide) come before Select, its Go to Artist
  // in place of the album's (Core's `orderMenuEntries`).
  const entries = orderMenuEntries<MenuChoice>(
    choices,
    [],
    (releaseEntries ?? []).map((entry) => ({ ...entry, onPress: closing(entry.onPress) })),
  );
  const sheet = menuSheet("album", entries, {
    play: {
      run: (shuffle) => {
        close();
        void playDiscoverSongs(listed, undefined, context, { shuffle });
      },
      shuffleLabel: strings.itemActions.playLabels.shuffle,
    },
  });

  return (
    <>
      <YtAlbumHeading album={album} />
      <MenuChoices {...sheet} />
    </>
  );
}
