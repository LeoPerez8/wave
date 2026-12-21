import { RADIUS, nowPlayingDownload } from "@wave/core";
import { lyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";
import { readMenuSound } from "@/library/findLyricsAndGenre";
import { LibraryStore } from "@/library/LibraryStore";

import { appRuntime } from "@/library/runtime";
import { router } from "@/lib/timingRouter";
import { useFollow } from "@/library/follows";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { followMenuPress } from "@/library/FollowButton";
import {
  currentEntry,
  downloadSlot,
  orderMenuEntries,
  settleSlot,
  type DownloadOrigin,
  type DownloadSlotAction,
  type UnsearchedSong,
  isUnsearchedTrackId,
  downloadGroupKey,
  playlistDownloadOrigin,
  queuePlaylistPlace,
  ytPlaylistMenuDownloads,
  FAVORITES_ORIGIN,
  favoritesMenuDownloads,
  type FavoriteEntry,
  type PlayingSongCardVersion,
} from "@wave/core";
import { toggleShuffle, cycleRepeat } from "./actions";
import { useContext, useEffect, useState, type ReactNode } from "react";

import { ArtistImage } from "@/catalog/ArtistImage";
import { CELL } from "@/catalog/grid";
import { Mosaic } from "@/catalog/Mosaic";
import type { LibrarySection } from "@/catalog/sections";
import type { LibraryCounts } from "@wave/client/db/counts";
import {
  favoriteEntriesQuery,
  playlistQuery,
  readCollectionSongs,
  useSectionSongCounts,
} from "@/library/hooks";
import type {
  AlbumRow,
  ArtistRow,
  GenreRow,
  FavoriteRow,
  PlaylistEntryRow,
  PlaylistRow,
  SongRow,
} from "@wave/client";
import { songsWithIds } from "@/library/sectionSongs";
import { readSongStates, songStatesRead } from "@/library/songStates";
import { libraryQueryResult } from "@/library/sharedQueries";
import { pressedMenuAllowed, pressedRect } from "@/motion/pressedRect";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { MenuChoices, type MenuChoice, type MenuCardChoice } from "@/overlay/MenuChoices";
import { menuSheet } from "@/overlay/menuSheet";
import { afterCardDrawn } from "@/overlay/afterCardDrawn";
import { followUp, openOverlay, OverlayId } from "@/overlay/overlay";
import { openYtSongActions } from "@/ytmusic/YtSongActions";
import { showToast } from "@/overlay/toast";
import { useLoadedInLibrary, useLoadedLibraryFinder } from "@/ytmusic/libraryFinder";
import { useDownloadGroupMenuEntries } from "@/ytmusic/DownloadGroupControls";
import {
  downloadGroupControlsNow,
  runFavoritesDownloadAction,
  runYtPlaylistDownloadAction,
  useFavoritesDownload,
  useYtPlaylistDownload,
} from "@/ytmusic/YtDownloads";

import { targetHeading, type ActionItems, type Heading, type PlaylistPlace } from "./actionTargets";
import {
  isSongMenu,
  menuReadsSongs,
  songMenuActions,
  useItemActions,
  type ActionEntry,
} from "./itemActions";
import { readPlaylistMenuFacts, readPlaylistMenuSlots } from "./playlistMenuReads";
import { queueState } from "./Queue";
import { playTarget } from "./playTarget";
import { queueTracks } from "./queueTracks";
import { jamCardEntries } from "./saveJam";
import { songMenuTarget } from "./songMenuTarget";
import { savedNowPlayingButtons } from "@/settings/nowPlayingButtons";
import { openPlayingLyrics } from "@/nowPlaying/openLyrics";
import { nowPlayingSongActions, songActionFailed } from "@/nowPlaying/playingSong";
import { playingSongTarget } from "@/nowPlaying/songLookup";
import { partyState } from "@/party/party";
import { playingSongCardRows } from "./playingSongCardRows";
import type { PlayingSongTarget } from "@wave/client";
import { songHasFile } from "@wave/client";
import { useMissingSongDownloadStatus, useYtDownloadStatus } from "@/ytmusic/YtDownloads";
import { usePlayingSongAnswer } from "@/nowPlaying/playingSong";

const NO_ENTRIES: readonly PlaylistEntryRow[] = [];
const NO_FAVORITES: readonly FavoriteEntry<FavoriteRow>[] = [];
const NO_SONGS: readonly SongRow[] = [];
const NO_DOWNLOADS: readonly MenuChoice[] = [];
const NO_SLOT: readonly DownloadSlotAction[] = [];

/**
 * What a collection's menu opened from, read at the press (#1644): never its songs. A
 * playlist's reserved download rows, and an album's missing songs.
 */
interface OpenedWith {
  /** The rows a playlist's download entries settle into (Core's `downloadSlot`). */
  readonly downloadSlot?: readonly DownloadSlotAction[] | undefined;
  /** An album's missing songs, one indexed read: its download entries show from the first frame. */
  readonly albumMissingSongs?: readonly (readonly number[])[] | undefined;
  /** Favorites' songs, read as its Library entry's menu opened: its download entries. */
  readonly favorites?: readonly FavoriteEntry<FavoriteRow>[] | undefined;
}
const OPENED_WITH_NOTHING: OpenedWith = {};

/** How a menu was opened. */
export interface MenuOptions {
  readonly extraEntries?: readonly MenuChoice[] | undefined;
  /** Entries that end the menu's list, never behind More (Library Health's Leave as Is; Core's `menuLayout`). */
  readonly lastEntries?: readonly MenuChoice[] | undefined;
  /** The list it was opened from can select: the menu offers Select, which calls this. */
  readonly onSelect?: (() => void) | undefined;
  /** The song is the one playing: Core builds its playing-song card action plan. */
  readonly playing?: boolean | undefined;
  /**
   * A song's menu offers Magic Queue, which runs this instead of a Magic Queue from the song
   * (an Other orbits song's: the queue that follows that person's taste).
   */
  readonly magicQueue?: (() => void) | undefined;
  /** The captured playing song, for entries that run the matching Now Playing slot action. */
  readonly playingTarget?: PlayingSongTarget | null | undefined;
  /** Which version of the playing song's card opens (`PlayingCard`); the full card by default. */
  readonly playingCard?: PlayingCard | undefined;
}

/** The playing song's card version (stories 37a, 38d), as Core's `playingSongCard` takes it. */
export type PlayingCard = PlayingSongCardVersion;

/**
 * Opens [target]'s menu, drawn by [render], as a sheet docked to the bottom
 * edge, whatever row (or button) opened it; what was pressed ([anchor], taken
 * at the press) stays highlighted above the veil.
 */
const openItemCard = (
  target: ActionItems,
  render: (close: () => void) => ReactNode,
  anchor = pressedRect(),
): void => {
  openOverlay({
    label:
      targetHeading(target, undefined)?.title ?? currentLocalisation().strings.playbackText.actions,
    anchor,
    sheet: true,
    render,
    // A menu's content reads its own state: it's built once per open (#1641).
    keepsContent: true,
  });
};

/**
 * Opens [target]'s menu. A collection's menu is given what it [opened] with: never its songs,
 * which it reads after its first frame for the reserved rows that wait for them (#1644).
 */
const openActions = (
  target: ActionItems,
  options: MenuOptions = {},
  anchor = pressedRect(),
  opened: OpenedWith = OPENED_WITH_NOTHING,
): void =>
  isSongMenu(target)
    ? openSongActions(target, options, anchor)
    : openItemCard(
        target,
        (close) =>
          target.kind === "section" ? (
            <SectionActionsMenu target={target} close={close} opened={opened} />
          ) : (
            <ActionsMenu
              target={target}
              close={close}
              extraEntries={options.extraEntries}
              lastEntries={options.lastEntries}
              onSelect={options.onSelect}
              playing={options.playing}
              opened={opened}
            />
          ),
        anchor,
      );

const notOpenYet = (): void => undefined;

/**
 * Opens one song's menu with its entries worked out here, once, from what's in memory
 * (`songMenuActions`): the card follows no store while it shows, so nothing joins or moves
 * after its first frame, and each tap reads the state as it is then (#1643). With the stars
 * or dislikes not read yet, it reads them first.
 */
const openSongActions = (
  target: ActionItems,
  options: MenuOptions,
  anchor = pressedRect(),
): void => {
  const open = (missingSound = false) => {
    // The card's close, given once it renders (its `render` runs once per open).
    let close: () => void = notOpenYet;
    const actions = songMenuActions(
      target,
      {
        finish: () => close(),
        onSelect: options.onSelect,
        playing: options.playing,
        magicQueue: options.magicQueue,
      },
      missingSound,
    );
    openItemCard(
      target,
      (closeCard) => {
        close = closeCard;
        return (
          <SongActionsMenu
            target={target}
            actions={actions}
            extraEntries={options.extraEntries}
            lastEntries={options.lastEntries}
            playing={options.playing === true}
            playingTarget={options.playingTarget ?? null}
            playingCard={options.playingCard ?? "full"}
            close={closeCard}
          />
        );
      },
      anchor,
    );
  };
  const item = target.kind === "track" ? target.items[0] : undefined;
  const check = item && !("unsearched" in item) && lyricsAndGenreLookupsEnabled();
  if (!check && songStatesRead()) {
    open();
    return;
  }
  const allowed = pressedMenuAllowed();
  void followUp(async () => {
    const [missing] = await Promise.all([
      check
        ? readMenuSound(
            "song" in item ? [item.song.id] : [],
            "ytSong" in item ? [item.ytSong.videoId] : [],
          )
        : false,
      songStatesRead() ? undefined : readSongStates(),
    ]);
    if (allowed()) open(missing);
  });
};

const readAlbumsMissingSongs = (ids: readonly number[]) =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  appRuntime.runPromise(LibraryStore.use((store) => store.albumsMissingSongs(ids)));

/**
 * Opens the menu for an album, artist or genre without reading its songs (#1644): an artist's
 * or genre's at once, an album's after one indexed read of its missing songs, so its download
 * entries are there from the first frame. Fix Songs waits in its place until the songs, read
 * after the first frame, say whether it runs.
 */
const openCollectionActions = (target: ActionItems, options?: MenuOptions): void => {
  if (target.kind !== "album") {
    openActions(target, options);
    return;
  }
  const anchor = pressedRect();
  const allowed = pressedMenuAllowed();
  void followUp(async () => {
    const missing = await readAlbumsMissingSongs(target.items.map((album) => album.id)).catch(
      () => undefined,
    );
    if (!allowed()) return;
    openActions(target, options, anchor, { albumMissingSongs: missing });
  });
};

/** Opens the long-press menu for a track (in a playlist, pass its place there). */
export const openTrackActions = (
  song: SongRow,
  options: MenuOptions & { readonly playlistItem?: PlaylistPlace | undefined } = {},
): void =>
  openActions({ kind: "track", items: [{ song, playlistItem: options.playlistItem }] }, options);

/**
 * Opens the long-press menu for a playlist's unsearched entry: what a YT
 * Music entry's offers that needs no video (Play Next, Add to Queue, Add to
 * Playlist, Remove from Playlist, Go to Artist, Select).
 */
export const openUnsearchedActions = (
  song: UnsearchedSong,
  options: MenuOptions & { readonly playlistItem?: PlaylistPlace | undefined } = {},
): void =>
  openActions(
    { kind: "track", items: [{ unsearched: song, playlistItem: options.playlistItem }] },
    options,
  );

/** How a song's menu was opened, and its place in a playlist, which it can then be removed from. */
type SongMenuOptions = MenuOptions & { readonly playlistItem?: PlaylistPlace | undefined };

/**
 * Opens the long-press menu for the Library song [id], reading its row first:
 * a paged list (Library › Songs) holds only what its rows show.
 */
export const openTrackActionsById = (id: number, options: SongMenuOptions = {}): void => {
  const anchor = pressedRect();
  const allowed = pressedMenuAllowed();
  void followUp(async () => {
    // The stars and dislikes the menu plans from are read meanwhile, when they haven't been.
    const [[song]] = await Promise.all([
      songsWithIds([id]).catch(() => NO_SONGS),
      songStatesRead() ? undefined : readSongStates(),
    ]);
    if (!allowed()) return;
    if (song !== undefined)
      openActions(
        { kind: "track", items: [{ song, playlistItem: options.playlistItem }] },
        options,
        anchor,
      );
  });
};

/**
 * Opens the usual menu for the queued song [trackId] (an Up Next or History
 * row's long press, `songMenuTarget`), as its row elsewhere offers it. Given
 * the playlist entry it plays ([playlistItem], Core's `queuePlaylistPlace`),
 * it offers Remove from Playlist, which removes that entry.
 */
export const openQueuedSongActions = (trackId: string, options: SongMenuOptions = {}): void => {
  const target = songMenuTarget(trackId, queueTracks.get().get(trackId));
  switch (target?.kind) {
    case "library":
      openTrackActionsById(target.id, options);
      break;
    case "stream":
      if (options.playing === true)
        openActions(
          { kind: "track", items: [{ ytSong: target.song, playlistItem: options.playlistItem }] },
          options,
        );
      else openYtSongActions(target.song, options);
      break;
    case "unsearched":
      openUnsearchedActions(target.song, options);
      break;
  }
};

/**
 * Opens the playing song's [card]: the full one from Now Playing's ⋮ and the mini player's holds,
 * the one without the slots' actions from a hold on Now Playing's Play/Pause. Core's
 * `itemActions` and `ytSongActions` plan actions, and `playingSongCard` applies the shared order
 * and never-entry rules, and drops the slots' actions only for `withoutSlots`. Nothing opens with
 * no song on, nor for an unsearched song while its search runs.
 */
export const openPlayingActions = (card: PlayingCard): void => {
  const queue = queueState.get();
  const current = currentEntry(queue);
  if (current === null || isUnsearchedTrackId(current.trackId)) return;
  openQueuedSongActions(current.trackId, {
    playing: true,
    playingTarget: playingSongTarget(
      current.trackId,
      queueTracks.get().get(current.trackId)?.ytSong ?? null,
    ),
    playlistItem: queuePlaylistPlace(queue, current.key) ?? undefined,
    playingCard: card,
    // While the queue is a Jam, Save as Playlist leads the card (spec #2118).
    extraEntries: jamCardEntries(),
  });
};

/**
 * Opens the menu for a playlist: queue it, add it to another, download its YT
 * Music and unsearched entries (Core's `ytPlaylistDownload`), rename or delete it. It opens
 * from a few facts read at the press, never its entries (#1644): its download entries keep
 * reserved rows (Core's `downloadSlot`) that settle once the menu, after its first frame,
 * has read the playlist.
 */
export const openPlaylistActions = (playlist: PlaylistRow, options?: MenuOptions): void => {
  const anchor = pressedRect();
  const allowed = pressedMenuAllowed();
  const target: ActionItems = { kind: "playlist", items: [playlist] };
  void followUp(async () => {
    const { graveyard, downloadable } = await readPlaylistMenuFacts(playlist.id, {
      facts: (id) =>
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        appRuntime.runPromise(LibraryStore.use((store) => store.playlistMenuFacts(id))),
    });
    if (!allowed()) return;
    // Whether its songs are on their way is the download journal's, in memory.
    const origin = playlistDownloadOrigin(playlist);
    const onItsWay = origin !== null && downloadGroupControlsNow(downloadGroupKey(origin)) !== null;
    openActions(
      target,
      {
        ...options,
        extraEntries: [
          ...(options?.extraEntries ?? []),
          ...(!graveyard
            ? []
            : [
                {
                  action: "graveyard" as const,
                  label: currentLocalisation().strings.playlists.graveyard,
                  onPress: () =>
                    router.push({
                      pathname: "/library/playlist-graveyard/[id]",
                      params: { id: String(playlist.id) },
                    }),
                },
              ]),
        ],
      },
      anchor,
      { downloadSlot: downloadSlot({ downloadable, onItsWay }) },
    );
  });
};

/** Opens the long-press menu for an album (Play Next and Add to Queue take the whole album). */
export const openAlbumActions = (album: AlbumRow, options?: MenuOptions): void =>
  openCollectionActions({ kind: "album", items: [album] }, options);

/** Opens the long-press menu for an artist (their songs, in the artist screen's order). */
export const openArtistActions = (artist: ArtistRow, options?: MenuOptions): void =>
  openCollectionActions({ kind: "artist", items: [artist] }, options);

/** Opens the long-press menu for a genre (its songs, in the genre screen's order). */
export const openGenreActions = (genre: GenreRow, options?: MenuOptions): void =>
  openCollectionActions({ kind: "genre", items: [genre] }, options);

/**
 * Opens the menu for a Library entry (Songs, Albums…): every song it holds, in its order.
 * Favorites' also has its Download (Core's `favoritesDownload`), in a slot (Core's
 * `downloadSlot`) from its songs, read as it opens: the screen's own query, kept ready.
 */
export const openLibrarySectionActions = (section: LibrarySection): void => {
  const target: ActionItems = { kind: "section", items: [section] };
  if (section.slug !== "favorites") {
    openActions(target);
    return;
  }
  const anchor = pressedRect();
  const allowed = pressedMenuAllowed();
  void followUp(async () => {
    const favorites = (await libraryQueryResult(favoriteEntriesQuery)) ?? NO_FAVORITES;
    if (!allowed()) return;
    const downloadable = favorites.some((entry) =>
      entry.source === "library" ? !songHasFile(entry.track) : entry.source !== "unavailable",
    );
    const onItsWay = downloadGroupControlsNow(downloadGroupKey(FAVORITES_ORIGIN)) !== null;
    openActions(target, {}, anchor, {
      downloadSlot: downloadSlot({ downloadable, onItsWay }),
      favorites,
    });
  });
};

/** A Library entry's menu, which says how many songs it acts on: the only menu that counts. */
function SectionActionsMenu({
  target,
  close,
  opened,
}: {
  target: ActionItems;
  close: () => void;
  opened: OpenedWith;
}) {
  const sectionSongs = useSectionSongCounts();
  return (
    <ActionsMenu
      target={target}
      close={close}
      onSelect={undefined}
      sectionSongs={sectionSongs}
      opened={opened}
    />
  );
}

/**
 * Favorites' download entries (Core's `favoritesMenuDownloads`): Download Favorites, or Cancel
 * Favorites Download while its songs are on their way, then Retry Failed; none once every
 * favorite has a file. Pause Downloads or Resume Downloads comes first while they're on their
 * way.
 */
function useFavoritesDownloadEntries(
  entries: readonly FavoriteEntry<FavoriteRow>[],
  close: () => void,
): MenuChoice[] {
  const { strings } = useLocalisation();
  const inLibrary = useLoadedInLibrary();
  const download = useFavoritesDownload(entries, inLibrary);
  const pauseEntries = useDownloadGroupMenuEntries(
    downloadGroupKey(FAVORITES_ORIGIN),
    download.line !== null,
    close,
  );
  const entryChoices = favoritesMenuDownloads(download).map((action): MenuChoice => ({
    action,
    label: strings.downloads.favoritesActions[action],
    onPress: () => {
      close();
      runFavoritesDownloadAction(action, entries, inLibrary);
    },
    destructive: false,
  }));
  return [...pauseEntries, ...entryChoices];
}

/**
 * A playlist's download entries (Core's `ytPlaylistMenuDownloads`): Download
 * Playlist, or Cancel Playlist Download while its songs are on their way,
 * then Retry Failed, else Downloaded (a tap only says so); none without YT
 * Music or unsearched entries. The songs they queue remember [origin], the
 * playlist. Pause Downloads or Resume Downloads comes first while its songs are on their way
 * (#1475).
 */
function usePlaylistDownloadEntries(
  entries: readonly PlaylistEntryRow[],
  origin: DownloadOrigin | null,
  close: () => void,
): MenuChoice[] {
  const { strings } = useLocalisation();
  const inLibrary = useLoadedInLibrary();
  const libraryRead = useLoadedLibraryFinder() !== null;
  const group = origin === null ? null : downloadGroupKey(origin);
  const download = useYtPlaylistDownload(entries, inLibrary, group);
  const pauseEntries = useDownloadGroupMenuEntries(group, download.line !== null, close);
  const entryChoices = ytPlaylistMenuDownloads(download, libraryRead).map((action): MenuChoice =>
    action === "downloaded"
      ? {
          action,
          label: strings.downloads.downloaded,
          onPress: () => {
            close();
            void showToast(strings.downloads.downloaded);
          },
        }
      : {
          action,
          label: strings.downloads.playlistActions[action],
          onPress: () => {
            close();
            runYtPlaylistDownloadAction(action, entries, inLibrary, origin);
          },
          destructive: false,
        },
  );
  return [...pauseEntries, ...entryChoices];
}

/** What a collection menu's reserved rows settle from, read after its first frame (#1644). */
interface SlotReads {
  /** A playlist's entries, for its download entries; null unread. */
  readonly entries: readonly PlaylistEntryRow[] | null;
  /** The collection's Library songs, for Fix Songs; undefined unread. */
  readonly songs: readonly SongRow[] | undefined;
}
const UNREAD: SlotReads = { entries: null, songs: undefined };

/**
 * What [target]'s reserved rows wait for: its songs when [readsSongs] (Fix Songs), a playlist's
 * entries when [readsEntries] (its download entries). Null when they wait for nothing.
 */
const readSlots = async (
  target: ActionItems,
  readsSongs: boolean,
  readsEntries: boolean,
): Promise<SlotReads | null> => {
  switch (target.kind) {
    case "playlist": {
      const [playlist] = target.items;
      if (playlist === undefined || (!readsSongs && !readsEntries)) return null;
      // The playlist is opened once: its songs are its entries' (#1641). Through the playlist
      // screen's own query, which a screen kept ready shares instead of reading it again.
      return readPlaylistMenuSlots(playlist.id, readsSongs, {
        entries: (id) =>
          libraryQueryResult(playlistQuery(id)).then((detail) =>
            detail === undefined ? null : (detail?.items ?? []),
          ),
      });
    }
    case "album":
    case "artist":
    case "genre": {
      const [only] = target.items;
      if (only === undefined || !readsSongs) return null;
      const songs = await readCollectionSongs(target.kind, only.id).catch(() => NO_SONGS);
      return { entries: null, songs };
    }
    default:
      return null;
  }
};

/**
 * [target]'s slot reads (`readSlots`), started once the menu's first visible frame is drawn, so
 * the card shows before anything heavy runs; a card prepared during a hold waits for the delay,
 * so a tap reads nothing (#1645). Unread until they come.
 */
function useSlotReads(target: ActionItems, readsSongs: boolean, readsEntries: boolean): SlotReads {
  const [read, setRead] = useState(UNREAD);
  const card = useContext(OverlayId);
  useEffect(() => {
    let open = true;
    const stop = afterCardDrawn(card, () => {
      void readSlots(target, readsSongs, readsEntries).then((value) => {
        if (open && value !== null) setRead(value);
      });
    });
    return () => {
      open = false;
      stop();
    };
  }, [card, target, readsSongs, readsEntries]);
  return read;
}

/**
 * A playlist's download rows, reserved as its menu opened ([slot], Core's `downloadSlot`): each
 * waits, faded, under the entry it stands for until the playlist's [entries] are read, then
 * settles to its download entries (`usePlaylistDownloadEntries`) in place (Core's `settleSlot`).
 */
function useDownloadSlotRows(
  slot: readonly DownloadSlotAction[],
  entries: readonly PlaylistEntryRow[] | null,
  origin: DownloadOrigin | null,
  favorites: readonly FavoriteEntry<FavoriteRow>[] | undefined,
  close: () => void,
): MenuChoice[] {
  const { strings } = useLocalisation();
  const playlistSettled = usePlaylistDownloadEntries(entries ?? NO_ENTRIES, origin, close);
  // Favorites' songs were read as its menu opened: its rows settle at once.
  const favoritesSettled = useFavoritesDownloadEntries(favorites ?? NO_FAVORITES, close);
  const labels =
    favorites === undefined
      ? strings.downloads.playlistActions
      : strings.downloads.favoritesActions;
  const settled =
    favorites !== undefined ? favoritesSettled : entries === null ? null : playlistSettled;
  return settleSlot(slot, settled).map((row): MenuChoice =>
    row.kind === "settled"
      ? row.entry
      : {
          action: row.action,
          label:
            row.action === "pauseDownloads" ? strings.downloads.run.pauseGroup : labels[row.action],
          onPress: waiting,
          waiting: true,
        },
  );
}

/** [entries] that close the menu before they run. */
const closing = (entries: readonly MenuChoice[], close: () => void): MenuChoice[] =>
  entries.map((entry) => ({
    ...entry,
    onPress: () => {
      close();
      entry.onPress();
    },
  }));

/** A waiting row's tap: it does nothing until its slot settles. */
const waiting = (): void => undefined;

/**
 * One song's menu card, its [actions] worked out as it opened (`openSongActions`): it reads
 * nothing and follows nothing while it shows.
 */
function SongActionsMenu({
  target,
  actions,
  extraEntries = NO_DOWNLOADS,
  lastEntries = NO_DOWNLOADS,
  playing = false,
  playingTarget,
  playingCard,
  close,
}: {
  target: ActionItems;
  actions: readonly ActionEntry[];
  extraEntries?: readonly MenuChoice[] | undefined;
  lastEntries?: readonly MenuChoice[] | undefined;
  playing?: boolean | undefined;
  playingTarget: PlayingSongTarget | null;
  playingCard: PlayingCard;
  close: () => void;
}) {
  const { strings } = useLocalisation();
  const answer = usePlayingSongAnswer(playing ? playingTarget : null);
  const track = answer?.track ?? null;
  const missingId = track !== null && !songHasFile(track) ? track.id : null;
  const ytStatus = useYtDownloadStatus(playingTarget?.song?.videoId ?? "");
  const missingStatus = useMissingSongDownloadStatus(missingId);
  const download = nowPlayingDownload(missingId === null ? ytStatus : missingStatus, {
    hasFile: track !== null && songHasFile(track),
  });
  if (playing) {
    const state = queueState.get();
    const sheet = playingSongCardRows({
      actions,
      card: playingCard,
      slots: savedNowPlayingButtons(),
      downloadKind: download.kind,
      shuffle: state.shuffle,
      repeat: state.repeat,
      labels: {
        lyrics: strings.playbackText.lyrics,
        shuffle: strings.playbackText.playingCardShuffle(state.shuffle ? "on" : "off"),
        repeat: strings.playbackText.playingCardRepeat(state.repeat),
        download: strings.playbackText.download,
      },
      toggleLyrics: () => {
        close();
        openPlayingLyrics();
      },
      toggleShuffle: () => {
        close();
        void toggleShuffle();
      },
      cycleRepeat: () => {
        close();
        void cycleRepeat();
      },
      download: () => {
        close();
        if (playingTarget !== null)
          void nowPlayingSongActions.download(playingTarget).catch(songActionFailed);
      },
      leading: extraEntries.map((entry) => ({
        ...entry,
        onPress: () => {
          close();
          entry.onPress();
        },
      })),
    });
    const more =
      partyState.get() === null
        ? sheet.more
        : [
            ...(sheet.more ?? []),
            {
              action: "partyRequests" as const,
              label: strings.party.end,
              destructive: true,
              onPress: () => {
                close();
                void import("@/party/PartyQr").then(({ confirmEndParty }) => confirmEndParty());
              },
            },
          ];
    return (
      <MenuCard heading={targetHeading(target, undefined)} cards={[]} {...sheet} more={more} />
    );
  }
  return (
    <ItemMenuCard
      target={target}
      actions={actions}
      extraEntries={closing(extraEntries, close)}
      lastEntries={closing(lastEntries, close)}
      play={(shuffle) => {
        close();
        playTarget(target, shuffle);
      }}
    />
  );
}

/**
 * The long-press menu for a track, an album, an artist, a playlist, a genre or
 * a Library entry: what it is, then its play cards and one quiet line per
 * other action (the shared list in `itemActions`, which the selection bar
 * offers too). A glass sheet docked to the bottom edge, whatever row opened it.
 */
function ActionsMenu({
  target,
  close,
  onSelect,
  sectionSongs,
  opened = OPENED_WITH_NOTHING,
  playing,
  extraEntries = [],
  lastEntries = NO_DOWNLOADS,
}: {
  target: ActionItems;
  extraEntries?: readonly MenuChoice[] | undefined;
  lastEntries?: readonly MenuChoice[] | undefined;
  close: () => void;
  onSelect: (() => void) | undefined;
  /** The song is the one playing: Core builds its playing-song card action plan. */
  playing?: boolean | undefined;
  /** Each Library entry's song count, for a Library entry's heading (`SectionActionsMenu`). */
  sectionSongs?: LibraryCounts | undefined;
  /** What a collection's menu opened from (`OpenedWith`). */
  opened?: OpenedWith | undefined;
}) {
  const slot = opened.downloadSlot ?? NO_SLOT;
  // Read once, as the menu opens: whether Fix Songs waits for the songs read after the first frame.
  const [songsInSlot] = useState(() => menuReadsSongs(target));
  const read = useSlotReads(target, songsInSlot, slot.length > 0);
  const actions = useItemActions(target, {
    surface: "menu",
    finish: close,
    onSelect,
    collectionSongs: read.songs,
    songsInSlot,
    albumMissingSongs: opened.albumMissingSongs,
    playing,
  });
  const { strings } = useLocalisation();
  const artist = target.kind === "artist" ? target.items[0] : undefined;
  const follow = useFollow(artist?.name ?? "");
  const followEntries: readonly MenuChoice[] =
    artist === undefined
      ? []
      : [
          {
            action: "follow",
            label: follow === null ? strings.playbackText.follow : strings.playbackText.following,
            onPress: () => followMenuPress(artist, close),
          },
        ];
  const playlist = target.kind === "playlist" ? target.items[0] : undefined;
  const downloads = useDownloadSlotRows(
    slot,
    read.entries,
    playlist === undefined ? null : playlistDownloadOrigin(playlist),
    opened.favorites,
    close,
  );
  return (
    <ItemMenuCard
      target={target}
      sectionSongs={sectionSongs}
      actions={actions}
      downloads={downloads}
      extraEntries={[...followEntries, ...closing(extraEntries, close)]}
      lastEntries={closing(lastEntries, close)}
      play={(shuffle) => {
        close();
        playTarget(target, shuffle);
      }}
    />
  );
}

/**
 * [target]'s menu card: what it is, then its cards, its list and More, laid
 * out from [actions] (`menuSheet`; a collection's Play and Shuffle run
 * [play]), a playlist's [downloads] after Add to Playlist.
 */
function ItemMenuCard({
  target,
  sectionSongs,
  actions,
  downloads = NO_DOWNLOADS,
  extraEntries = NO_DOWNLOADS,
  lastEntries = NO_DOWNLOADS,
  play,
}: {
  target: ActionItems;
  /** Each Library entry's song count, for a Library entry's heading. */
  sectionSongs?: LibraryCounts | undefined;
  actions: readonly ActionEntry[];
  /** A playlist's download entries; none for other targets. */
  downloads?: readonly MenuChoice[];
  extraEntries?: readonly MenuChoice[];
  /** Entries that end the menu's list (`MenuOptions.lastEntries`). */
  lastEntries?: readonly MenuChoice[];
  /** A collection's Play ([shuffle] false) and Shuffle: closes the menu and plays it. */
  play: (shuffle: boolean) => void;
}) {
  const { strings } = useLocalisation();
  // A playlist's download entries follow Add to Playlist, before Rename and Delete; Select
  // comes after the extra entries. The layout then takes the cards and what waits behind More.
  const sheet = menuSheet(
    target.kind,
    orderMenuEntries<MenuChoice>(actions, downloads, extraEntries),
    {
      play: { run: play, shuffleLabel: strings.itemActions.playLabels.shuffle },
      last: lastEntries,
    },
  );

  return (
    <MenuCard
      heading={targetHeading(target, sectionSongs)}
      // A Library entry's heading counts the songs it acts on, which its row doesn't show.
      alwaysHeading={target.kind === "section"}
      {...sheet}
    />
  );
}

/**
 * What a menu's sheet draws: its heading (always, as the sheet may cover the
 * row it came from), then its play cards and entries.
 */
function MenuCard({
  heading: head,
  alwaysHeading = false,
  cards,
  entries,
  more,
}: {
  heading: Heading | undefined;
  /** Shows the heading even under a highlight (`CardHeading`'s `always`). */
  alwaysHeading?: boolean;
  cards: readonly MenuCardChoice[];
  entries: readonly MenuChoice[];
  more?: readonly MenuChoice[] | undefined;
}) {
  return (
    <>
      {head !== undefined && (
        <CardHeading always={alwaysHeading}>
          {head.covers !== undefined && (
            <Mosaic paths={head.covers} size={CELL * 5} radius={RADIUS.badge} />
          )}
          {head.artist !== undefined && <ArtistImage artist={head.artist} size={CELL * 5} />}
          <CardHeadingLines title={head.title} subtitle={head.subtitle} />
        </CardHeading>
      )}
      <MenuChoices cards={cards} entries={entries} more={more} />
    </>
  );
}
