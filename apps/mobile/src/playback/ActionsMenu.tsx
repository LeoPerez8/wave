import { nowPlayingDownload } from "@wave/core";
import { lyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";
import { readMenuSound } from "@/library/findLyricsAndGenre";
import { preparePlaylistTimeline } from "@/library/playlistTimeline";
import { LibraryStore } from "@/library/LibraryStore";

import { appRuntime } from "@/library/runtime";
import { router } from "@/lib/timingRouter";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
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
  type PlayingSongCardVersion,
  type SongShortcut,
  type TakeOutPlace,
} from "@wave/core";
import { toggleShuffle, cycleRepeat } from "./actions";
import { useSongRemovalLines } from "./songRemovalLines";
import { useMenuMarks } from "./useMenuMarks";
import {
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { MenuArtistPortrait } from "@/overlay/MenuArtwork";
import { MenuMosaic } from "@/overlay/MenuMosaic";
import { playlistQuery, readCollectionSongs } from "@/library/hooks";
import type { AlbumRow, ArtistRow, PlaylistEntryRow, PlaylistRow, SongRow } from "@wave/client";
import { removeListDownloads, useRemoveDownloadsLine } from "@/library/removeListDownloads";
import type { DownloadsOf } from "@wave/client/db/removeDownloads";
import { songsWithIds } from "@/library/sectionSongs";
import { readSongStates, songStatesRead } from "@/library/songStates";
import { libraryQueryResult } from "@/library/sharedQueries";
import { pressedMenuAllowed, pressedRect } from "@/motion/pressedRect";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { MenuChoices, type MenuChoice, type MenuCardChoice } from "@/overlay/MenuChoices";
import { menuSheet } from "@/overlay/menuSheet";
import { getSongShortcuts } from "@/settings/songShortcuts";
import { afterCardDrawn } from "@/overlay/afterCardDrawn";
import { followUp, openOverlay, OverlayId } from "@/overlay/overlay";
import { openYtSongActions } from "@/ytmusic/YtSongActions";
import { useLoadedInLibrary, useLoadedLibraryFinder } from "@/ytmusic/libraryFinder";
import { useDownloadGroupMenuEntries } from "@/ytmusic/DownloadGroupControls";
import {
  downloadGroupControlsNow,
  runYtPlaylistDownloadAction,
  useYtPlaylistDownload,
} from "@/ytmusic/YtDownloads";

import {
  targetHeading,
  type ActionItems,
  type GenreItem,
  type Heading,
  type PlaylistPlace,
} from "./actionTargets";
import {
  isSongMenu,
  menuCollection,
  menuReadsSongs,
  prepareItemDetails,
  songMenuActions,
  useItemActions,
  type ActionEntry,
} from "./itemActions";
import { readPlaylistMenuFacts, readPlaylistMenuSlots } from "./playlistMenuReads";
import { queueState } from "./Queue";
import { playTarget } from "./playTarget";
import { queueTracks } from "./queueTracks";
import { saveQueueEntry } from "./saveQueue";
import { songMenuTarget } from "./songMenuTarget";
import { StreamedCover } from "./StreamedCover";
import { savedNowPlayingButtons } from "@/settings/nowPlayingButtons";
import { openPlayingLyrics } from "@/nowPlaying/openLyrics";
import { nowPlayingSongActions, songActionFailed } from "@/nowPlaying/playingSong";
import { playingSongTarget } from "@/nowPlaying/songLookup";
import { partyState } from "@/party/party";
import { playingSongCardRows, type SaveQueueEntry } from "./playingSongCardRows";
import type { PlayingSongTarget } from "@wave/client";
import { songHasFile } from "@wave/client";
import { useMissingSongDownloadStatus, useYtDownloadStatus } from "@/ytmusic/YtDownloads";
import { usePlayingSongAnswer } from "@/nowPlaying/playingSong";

const NO_ENTRIES: readonly PlaylistEntryRow[] = [];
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
  /** All of an album is downloaded: its menu offers Remove Downloads. */
  readonly allDownloaded?: boolean | undefined;
  /** An album's missing songs, one indexed read: its download entries show from the first frame. */
  readonly albumMissingSongs?: readonly (readonly number[])[] | undefined;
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
  /** The playing song's card offers Save as Playlist, which saves the queue. */
  readonly saveAsPlaylist?: SaveQueueEntry | undefined;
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
    label: targetHeading(target)?.title ?? currentLocalisation().strings.playbackText.actions,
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
 * After a read of its own, a caller hands on the press's [allowed]: the press is only known
 * while its handler runs.
 */
const openActions = (
  target: ActionItems,
  options: MenuOptions = {},
  anchor = pressedRect(),
  opened: OpenedWith = OPENED_WITH_NOTHING,
  allowed = pressedMenuAllowed(),
): void =>
  isSongMenu(target)
    ? openSongActions(target, options, anchor, allowed)
    : openItemCard(
        target,
        (close) => (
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
 * (`songMenuActions`): only reversible controls update, so nothing joins or moves
 * after its first frame, and each tap reads the state as it is then (#1643). With the stars
 * or dislikes not read yet, it reads them first.
 */
const openSongActions = (
  target: ActionItems,
  options: MenuOptions,
  anchor: ReturnType<typeof pressedRect>,
  allowed: () => boolean,
): void => {
  const open = (missingSound = false) => {
    prepareItemDetails(target);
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
            saveAsPlaylist={options.saveAsPlaylist}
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

const readAlbumAllDownloaded = (id: number) =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  appRuntime.runPromise(LibraryStore.use((store) => store.albumAllDownloaded(id)));

/**
 * Opens the menu for an album, artist or genre without reading its songs (#1644): an artist's
 * or genre's at once, an album's after indexed reads of its missing songs and of whether it's
 * all downloaded, so its download entries are there from the first frame. Fix Songs waits in its
 * place until the songs, read after the first frame, say whether it runs.
 */
const openCollectionActions = (target: ActionItems, options?: MenuOptions): void => {
  if (target.kind !== "album") {
    openActions(target, options);
    return;
  }
  const anchor = pressedRect();
  const allowed = pressedMenuAllowed();
  void followUp(async () => {
    const [only] = target.items;
    const [missing, allDownloaded] = await Promise.all([
      readAlbumsMissingSongs(target.items.map((album) => album.id)).catch(() => undefined),
      only === undefined ? false : readAlbumAllDownloaded(only.id).catch(() => false),
    ]);
    if (!allowed()) return;
    openActions(target, options, anchor, {
      albumMissingSongs: missing,
      allDownloaded,
    });
  });
};

/**
 * Opens the long-press menu for a track (in a playlist, pass its place there; on a smart playlist
 * songs can be taken out of, where and by which key).
 */
export const openTrackActions = (
  song: SongRow,
  options: MenuOptions & {
    readonly playlistItem?: PlaylistPlace | undefined;
    readonly smartPlaylist?: TakeOutPlace | undefined;
  } = {},
): void =>
  openActions(
    {
      kind: "track",
      items: [{ song, playlistItem: options.playlistItem, smartPlaylist: options.smartPlaylist }],
    },
    options,
  );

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
        OPENED_WITH_NOTHING,
        allowed,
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
    saveAsPlaylist: saveQueueEntry(),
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
  preparePlaylistTimeline(playlist.id);
  const target: ActionItems = { kind: "playlist", items: [playlist] };
  void followUp(async () => {
    const { downloadable, allDownloaded } = await readPlaylistMenuFacts(playlist.id, {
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
          {
            action: "playlistTimeline",
            label: currentLocalisation().strings.playlists.timeline,
            onPress: () =>
              router.push({
                pathname: "/library/playlist-timeline/[id]",
                params: { id: String(playlist.id) },
              }),
          },
          ...(options?.extraEntries ?? []),
        ],
      },
      anchor,
      { downloadSlot: downloadSlot({ downloadable, allDownloaded, onItsWay }) },
    );
  });
};

/** Opens the long-press menu for an album (Play Next and Add to Queue take the whole album). */
export const openAlbumActions = (album: AlbumRow, options?: MenuOptions): void =>
  openCollectionActions({ kind: "album", items: [album] }, options);

/** Opens the long-press menu for an artist (their songs, in the artist screen's order). */
export const openArtistActions = (artist: ArtistRow, options?: MenuOptions): void =>
  openCollectionActions({ kind: "artist", items: [artist] }, options);

/** Opens the long-press menu for a genre or a family (its songs, in the genre screen's order). */
export const openGenreActions = (genre: GenreItem, options?: MenuOptions): void =>
  openCollectionActions({ kind: "genre", items: [genre] }, options);

/**
 * A playlist's download entries (Core's `ytPlaylistMenuDownloads`): Download
 * Playlist, or Cancel Playlist Download while its songs are on their way,
 * then Retry Failed, else Remove Downloads once all of it is downloaded
 * ([allDownloaded]: as the menu opened). The songs they queue remember [origin], the
 * playlist. Pause Downloads or Resume Downloads comes first while its songs are on their way
 * (#1475).
 */
function usePlaylistDownloadEntries(
  entries: readonly PlaylistEntryRow[],
  origin: DownloadOrigin | null,
  allDownloaded: boolean,
  playlistId: number | undefined,
  close: () => void,
): MenuChoice[] {
  const { strings } = useLocalisation();
  const inLibrary = useLoadedInLibrary();
  const libraryRead = useLoadedLibraryFinder() !== null;
  const group = origin === null ? null : downloadGroupKey(origin);
  const download = useYtPlaylistDownload(entries, inLibrary, group);
  const pauseEntries = useDownloadGroupMenuEntries(group, download.line !== null, close);
  const entryChoices = ytPlaylistMenuDownloads(download, libraryRead, allDownloaded).map(
    (action): MenuChoice =>
      action === "removeDownloads"
        ? {
            action,
            label: strings.itemActions.labels.removeDownloads,
            onPress: () => {
              close();
              if (playlistId !== undefined)
                void removeListDownloads({ kind: "playlist", id: playlistId }, "playlist");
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
      const collection = readsSongs ? menuCollection(target, "menu", true) : null;
      if (collection === null) return null;
      const songs = await readCollectionSongs(collection).catch(() => NO_SONGS);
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
  playlistId: number | undefined,
  close: () => void,
): MenuChoice[] {
  const { strings } = useLocalisation();
  const settled = usePlaylistDownloadEntries(
    entries ?? NO_ENTRIES,
    origin,
    slot.includes("removeDownloads"),
    playlistId,
    close,
  );
  return settleSlot(slot, entries === null ? null : settled).map((row, index): MenuChoice => {
    const place = `download ${index}`;
    return row.kind === "settled"
      ? { ...row.entry, slot: place }
      : {
          slot: place,
          action: row.action,
          label:
            row.action === "pauseDownloads" || row.action === "removeDownloads"
              ? strings.itemActions.labels[row.action]
              : strings.downloads.playlistActions[row.action],
          onPress: waiting,
          waiting: true,
        };
  });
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

/** Whose downloads [target]'s menu could remove, while it offers to ([offered]). */
const useDownloadsOf = (target: ActionItems, offered: boolean): DownloadsOf | null =>
  useMemo(() => {
    if (!offered || (target.kind !== "playlist" && target.kind !== "album")) return null;
    const [only] = target.items;
    return only === undefined ? null : { kind: target.kind, id: only.id };
  }, [target, offered]);

/** [entries] with what Remove Downloads frees, [line], under its label. */
const withRemovalLine = <E extends MenuChoice>(entries: readonly E[], line: string) =>
  entries.map((entry): MenuChoice =>
    entry.action === "removeDownloads" ? { ...entry, line } : entry,
  );

/** A waiting row's tap: it does nothing until its slot settles. */
const waiting = (): void => undefined;

const skipQueue = () => () => {};

/** One song's menu keeps its opening layout while its reversible controls update. */
function SongActionsMenu({
  target,
  actions: opened,
  extraEntries = NO_DOWNLOADS,
  lastEntries = NO_DOWNLOADS,
  playing = false,
  playingTarget,
  playingCard,
  saveAsPlaylist,
  close,
}: {
  target: ActionItems;
  actions: readonly ActionEntry[];
  extraEntries?: readonly MenuChoice[] | undefined;
  lastEntries?: readonly MenuChoice[] | undefined;
  playing?: boolean | undefined;
  playingTarget: PlayingSongTarget | null;
  playingCard: PlayingCard;
  saveAsPlaylist?: SaveQueueEntry | undefined;
  close: () => void;
}) {
  const { strings } = useLocalisation();
  const song = target.kind === "track" ? target.items[0] : undefined;
  // A sync must not move shortcuts or change which rows the open menu leaves to the slots.
  const [songShortcuts] = useState(getSongShortcuts);
  const [slots] = useState(() => (playing ? savedNowPlayingButtons() : []));
  const actions = useSongRemovalLines(useMenuMarks(opened, song), song);
  const subscribe = playing ? queueState.subscribe : skipQueue;
  const shuffle = useSyncExternalStore(subscribe, () => queueState.get().shuffle);
  const repeat = useSyncExternalStore(subscribe, () => queueState.get().repeat);
  const answer = usePlayingSongAnswer(playing ? playingTarget : null);
  const track = answer?.track ?? null;
  const missingId = track !== null && !songHasFile(track) ? track.id : null;
  const ytStatus = useYtDownloadStatus(playingTarget?.song?.videoId ?? "");
  const missingStatus = useMissingSongDownloadStatus(missingId);
  const download = nowPlayingDownload(missingId === null ? ytStatus : missingStatus, {
    hasFile: track !== null && songHasFile(track),
  });
  if (playing) {
    const sheet = playingSongCardRows({
      actions,
      card: playingCard,
      slots,
      downloadKind: download.kind,
      shuffle,
      repeat,
      labels: {
        party: strings.party,
        lyrics: strings.playbackText.lyrics,
        shuffle: strings.playbackText.playingCardShuffle(shuffle ? "on" : "off"),
        repeat: strings.playbackText.playingCardRepeat(repeat),
        download: strings.playbackText.download,
      },
      endParty:
        partyState.get() === null
          ? undefined
          : () => {
              close();
              void import("@/party/PartyQr").then(({ confirmEndParty }) => confirmEndParty());
            },
      toggleLyrics: () => {
        close();
        openPlayingLyrics();
      },
      toggleShuffle: () => {
        void toggleShuffle();
      },
      cycleRepeat: () => {
        void cycleRepeat();
      },
      download: () => {
        close();
        if (playingTarget !== null)
          void nowPlayingSongActions.download(playingTarget).catch(songActionFailed);
      },
      saveAsPlaylist: saveAsPlaylist && {
        ...saveAsPlaylist,
        entry: {
          ...saveAsPlaylist.entry,
          onPress: () => {
            close();
            saveAsPlaylist.entry.onPress();
          },
        },
      },
    });
    const [item] = target.kind === "track" ? target.items : [];
    const streamed =
      item !== undefined && "ytSong" in item && playingTarget !== null
        ? queueTracks.get().get(playingTarget.trackId)
        : undefined;
    return (
      <MenuCard
        heading={targetHeading(target)}
        cover={streamed && <StreamedCover track={streamed} />}
        cards={[]}
        {...sheet}
      />
    );
  }
  return (
    <ItemMenuCard
      target={target}
      songShortcuts={songShortcuts}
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
 * The long-press menu for a track, an album, an artist, a playlist or a genre:
 * what it is, then its play cards and one quiet line per other action (the
 * shared list in `itemActions`, which the selection bar offers too). A glass sheet docked to the bottom edge, whatever row opened it.
 */
function ActionsMenu({
  target,
  close,
  onSelect,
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
    allDownloaded: opened.allDownloaded,
    playing,
  });
  const playlist = target.kind === "playlist" ? target.items[0] : undefined;
  const downloads = useDownloadSlotRows(
    slot,
    read.entries,
    playlist === undefined ? null : playlistDownloadOrigin(playlist),
    playlist?.id,
    close,
  );
  const removes = [...actions, ...downloads].some(({ action }) => action === "removeDownloads");
  const line = useRemoveDownloadsLine(useDownloadsOf(target, removes));
  return (
    <ItemMenuCard
      target={target}
      actions={withRemovalLine(actions, line)}
      downloads={withRemovalLine(downloads, line)}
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
 * [target]'s menu card: what it is, then its cards, its list and More, laid
 * out from [actions] (`menuSheet`; a collection's Play and Shuffle run
 * [play]), a playlist's [downloads] after Add to Playlist.
 */
function ItemMenuCard({
  target,
  songShortcuts,
  actions,
  downloads = NO_DOWNLOADS,
  extraEntries = NO_DOWNLOADS,
  lastEntries = NO_DOWNLOADS,
  play,
}: {
  target: ActionItems;
  actions: readonly MenuChoice[];
  songShortcuts?: readonly SongShortcut[];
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
      songShortcuts,
    },
  );

  return <MenuCard heading={targetHeading(target)} {...sheet} />;
}

/**
 * What a menu's sheet draws: its heading (always, as the sheet may cover the
 * row it came from), then its play cards and entries.
 */
function MenuCard({
  heading: head,
  cover,
  cards,
  entries,
  more,
}: {
  heading: Heading | undefined;
  /** The heading's picture, in place of its covers. */
  cover?: ReactNode;
  cards: readonly MenuCardChoice[];
  entries: readonly MenuChoice[];
  more?: readonly MenuChoice[] | undefined;
}) {
  return (
    <>
      {head !== undefined && (
        <CardHeading>
          {cover ??
            (head.covers !== undefined && (
              <MenuMosaic title={head.title} paths={head.covers} path={head.artworkPath} />
            ))}
          {head.artist !== undefined && <MenuArtistPortrait artist={head.artist} />}
          <CardHeadingLines title={head.title} subtitle={head.subtitle} verbatim={head.verbatim} />
        </CardHeading>
      )}
      <MenuChoices cards={cards} entries={entries} more={more} />
    </>
  );
}
