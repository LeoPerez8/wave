import { soundDemand } from "@/dj/soundDemand";
import { beginTiming } from "@/lib/timing";
import { openCollaboration } from "@/collaboration/routes";
import { currentLocalisation } from "@/localisation/localisation";
import {
  confirmsFirst,
  COVERED_PATH,
  isDestructiveAction,
  isDetailPath,
  isDisliked,
  itemActions,
  playlistPlayback,
  playlistRemovals,
  toPlaylistSongs,
  unsearchedSongJob,
  type ActionItem,
  type ActionSubject,
  type ActionSurface,
  type DislikedSongs,
  type FavoriteSource,
  type ItemAction,
  type ItemActionEntry,
  type MagicSeed,
  type YtDownloads,
  type YtDownloadStatus,
  albumDownloadOrigin,
  collectionFixable,
  downloadGroupKey,
} from "@wave/core";
import * as Effect from "effect/Effect";
import * as Haptics from "expo-haptics";
import { usePathname } from "expo-router";
import { router } from "@/lib/timingRouter";
import { useMemo, useState } from "react";

import { followArtistLink, followStreamedArtistLink } from "@/library/ArtistChoice";
import { followMenuPress } from "@/library/FollowButton";
import { useFollow } from "@/library/follows";
import { confirmDeleteSongs, confirmRemoveSongs } from "@/library/deleteSongs";
import { removeListDownloads } from "@/library/removeListDownloads";
import type { LinkRows } from "@wave/client/db/links";
import { songHasFile, type ArtistRow, type SongRow } from "@wave/client";
import {
  favoriteIdsNow,
  withoutFileVideosNow,
  useLiveFavoriteIds,
  useLiveFavoriteWithoutFileVideos,
} from "@/library/favorites";
import { dislikedSongsNow, useDislikedSongs } from "@/library/dislikes";
import { dislikeFailed, dislikeSongs } from "@/library/dislikeSongs";
import { starSongs } from "@/library/starSongs";
import { fixSongs } from "@/library/findLyricsAndGenre";
import {
  useAlbumsMissingSongs,
  linkRowsAhead,
  useCollectionSongs,
  useMissingMenuSound,
  useLinkRows,
  type CollectionOfSongs,
} from "@/library/hooks";
import {
  adjustPlaylistImageFlow,
  changePlaylistImageFlow,
  confirmDeletePlaylists,
  openAddToPlaylist,
  removePlaylistImageFlow,
  renamePlaylistFlow,
} from "@/library/PlaylistSheets";
import { pinnedPlaylists, setPlaylistPinned } from "@/library/playlistOrder";
import { removePlaylistItems } from "@/library/playlists";
import { removePlaysWithUndo } from "@/library/removedPlays";
import { openReleaseDate } from "@/library/ReleaseDateSheet";
import type { DetailedSong } from "@wave/client/songDetails";
import { openSongDetails } from "@/library/SongDetails";
import { listedDetails, prepareSongDetails } from "@/library/songDetailsAhead";
import {
  libraryReleaseSong,
  streamedReleaseSong,
  type ReleaseDateSong,
} from "@/library/releaseSong";
import { currentPath, openAlbum } from "@/library/routes";
import { openStreamedSongAlbum } from "@/library/pageOpening";
import { openRelated } from "@/nowPlaying/openRelated";
import { leaveNowPlayingFor } from "@/nowPlaying/leaveNowPlaying";
import { pathInSight } from "@/nowPlaying/pageInSight";
import { isNowPlayingShown } from "@/nowPlaying/sheet";
import { openParty } from "@/party/openParty";
import { showError } from "@/overlay/alert";
import { takeOutOfSmartPlaylist } from "@/madeForYou/takeOutSongs";
import {
  lyricsAndGenreLookupsEnabled,
  useLyricsAndGenreLookupsEnabled,
} from "@/settings/lyricsAndGenre";
import { ytMusicEnabled, useYtMusicEnabled } from "@/settings/ytMusic";
import { openSharePlaylist } from "@/share/sharePlaylist";
import {
  leavePlaylistFlow,
  makeCollaborativeFlow,
  otherMembers,
  useCollaborations,
} from "@/collaboration/collaborativePlaylists";
import type { CollaborativePlaylist } from "@wave/client/db/collaborations";
import { shareLibrarySong, shareStreamedSong } from "@/share/songShare";
import {
  cancelMissingSongDownloads,
  downloadMissingSongs,
  missingSongDownloadStatusNow,
  runMissingSongsDownloadAction,
  useMissingSongDownloadStatus,
  useMissingSongDownloadStatuses,
  downloadYtSong,
} from "@/ytmusic/YtDownloads";
import {
  currentLibraryFinder,
  knownLibraryFinder,
  useLibraryFinder,
  type FindInLibrary,
} from "@/ytmusic/libraryFinder";
import { toggleDownloadGroup, useDownloadGroupState } from "@/ytmusic/DownloadGroupControls";
import { ytAlbumPageHere } from "@/ytmusic/routes";
import { streamedArtistContextNow, useStreamedArtistContext } from "@/ytmusic/streamedArtist";

import {
  collectionSongFacts,
  genreItemIds,
  targetCount,
  targetEntries,
  targetMarkSongs,
  targetFacts,
  targetHeading,
  hasStreamedSongs,
  targetStreamedArtistNames,
  isLibraryTrack,
  isUnsearchedTrack,
  tracksTarget,
  type ActionItems,
  type GenreItem,
  type TargetEntry,
  type TrackItem,
} from "./actionTargets";
import { addToQueue, playNext, queueDiscoverSongs, removeQueueEntries } from "./actions";
import { entriesOnce, type MenuMark } from "./menuOnce";
import { trackDestination, type MenuDestination } from "./menuDestinations";
import { goToArtistPress } from "./goToArtistPress";
import { startMagicQueue } from "./MagicQueue";
import { runMagicQueueStart, startMagicQueueFromStream } from "./magicQueueStart";

/**
 * Wave's actions on library items, defined once for the long-press menu (one
 * item) and the selection bar (the checked items): Core's `itemActions`
 * decides which entries show, this module what each one does. What they act
 * on is `actionTargets.ts`.
 */

/** One entry, as a menu row or a bar button shows it. */
export interface ActionEntry extends MenuMark {
  readonly line?: string | undefined;
  readonly action: ItemAction;
  readonly label: string;
  readonly onPress: () => void;
  /** Deletes something for good: shown in the destructive colour. */
  readonly destructive: boolean;
  /**
   * A reserved slot's entry still waiting for what it needs read (#1644): it keeps its place,
   * drawn faded, and a tap does nothing.
   */
  readonly waiting?: boolean | undefined;
  /** One song's Go to Album or Go to Artist: where it leads (`trackDestination`, #2377). */
  readonly destination?: MenuDestination | undefined;
}

export interface ActionOptions {
  readonly surface: ActionSurface;
  /** Runs before an entry's action: the menu closes, the selection ends. */
  readonly finish: () => void;
  /** The menu's list can select: offers Select, which calls this. */
  readonly onSelect?: (() => void) | undefined;
  /** The songs of the collection the menu is about, once read (`songsInSlot`). */
  readonly collectionSongs?: readonly SongRow[] | undefined;
  /**
   * The menu reads its collection's songs itself, after its first frame (#1644): until
   * [collectionSongs] come, Fix Songs waits in its place, and it stays there, waiting, when
   * none of them is a file it can fix. Nothing here reads them.
   */
  readonly songsInSlot?: boolean | undefined;
  /** An album menu's missing songs, read as it opened: nothing here reads them again. */
  readonly albumMissingSongs?: readonly (readonly number[])[] | undefined;
  /** An album menu's album is all downloaded, read as it opened: it offers Remove Downloads. */
  readonly allDownloaded?: boolean | undefined;
  /** The song is the one playing: Core's `itemActions` offers Party Requests instead of Play Next and Add to Queue. */
  readonly playing?: boolean | undefined;
  /** The menu's Magic Queue runs this instead (an Other orbits song's, the orbit's queue). */
  readonly magicQueue?: (() => void) | undefined;
}

/**
 * What a Magic Queue started from [target]'s menu grows from: its one Library song, album, artist
 * or playlist. A streamed song starts its own (`startMagicQueueFromStream`).
 */
const magicSeed = (target: ActionItems): MagicSeed | null => {
  switch (target.kind) {
    case "track": {
      const [only] = target.items;
      return only === undefined || !isLibraryTrack(only)
        ? null
        : { kind: "track", id: String(only.song.id), title: only.song.title };
    }
    case "album": {
      const [only] = target.items;
      return only === undefined ? null : { kind: "album", id: String(only.id), title: only.title };
    }
    case "artist":
    case "playlist": {
      const [only] = target.items;
      return only === undefined
        ? null
        : { kind: target.kind, id: String(only.id), title: only.name };
    }
    default:
      return null;
  }
};

/** A song's own cover, as the phone or YouTube Music has it. */
const trackCover = (item: TrackItem): string | undefined =>
  isLibraryTrack(item)
    ? (item.song.artworkPath ?? undefined)
    : "ytSong" in item && ytMusicEnabled()
      ? (item.ytSong.artworkUrl ?? undefined)
      : undefined;

/** The one missing song [target] is, if it is one: its menu offers its download. */
const onlyMissingSong = (target: ActionItems): number | null => {
  const only = target.kind === "track" && target.items.length === 1 ? target.items[0] : undefined;
  return only === undefined || !isLibraryTrack(only) || songHasFile(only.song)
    ? null
    : only.song.id;
};

/**
 * The Library finder, read only while YT Music songs are among the items
 * ([streams]): the Library song each is by now, if any.
 */
const useStreamedSongFinder = (streams: boolean): FindInLibrary => useLibraryFinder(streams);

/** A genre's songs, or a family's (#2856), as a collection a menu reads. */
const genreCollection = (item: GenreItem): CollectionOfSongs =>
  "genres" in item
    ? { kind: "genre", genreIds: genreItemIds(item) }
    : { kind: "genre", id: item.id };

/**
 * The one album, artist, playlist or genre [target]'s menu is about, while
 * online lookups are on: its songs tell whether it offers Fix Songs.
 */
export const menuCollection = (
  target: ActionItems,
  surface: ActionSurface,
  onlineLookups: boolean,
): CollectionOfSongs | null => {
  if (surface !== "menu" || !onlineLookups || target.items.length !== 1) return null;
  switch (target.kind) {
    case "album":
    case "artist":
    case "playlist": {
      const [only] = target.items;
      return only === undefined ? null : { kind: target.kind, id: only.id };
    }
    case "genre": {
      const [only] = target.items;
      return only === undefined ? null : genreCollection(only);
    }
    default:
      return null;
  }
};

const NO_SONGS: readonly SongRow[] = [];

/**
 * Whether [target]'s menu reads its collection's songs, after its first frame (#1644): one
 * album, artist, playlist or genre while online lookups are on, whose Fix Songs waits for them.
 */
export const menuReadsSongs = (target: ActionItems): boolean =>
  menuCollection(target, "menu", lyricsAndGenreLookupsEnabled()) !== null;

interface PlanOptions {
  readonly surface: ActionSurface;
  readonly selectable: boolean;
  /** The collection's songs, once read. */
  readonly collectionSongs?: readonly SongRow[] | undefined;
  /** The menu reads them itself after its first frame (`ActionOptions.songsInSlot`). */
  readonly songsInSlot?: boolean | undefined;
  /** An album menu's missing songs, read as it opened. */
  readonly albumMissingSongs?: readonly (readonly number[])[] | undefined;
  readonly allDownloaded?: boolean | undefined;
  readonly playing?: boolean | undefined;
}

/**
 * The entries for [target] (`usePlan`), and its albums' missing
 * songs as Track ids, all albums' in one list: what their download entries
 * act on.
 */
function usePlan(
  target: ActionItems,
  favorites: ReadonlySet<number>,
  {
    surface,
    selectable,
    collectionSongs: readFirst,
    songsInSlot = false,
    albumMissingSongs,
    allDownloaded,
    playing,
  }: PlanOptions,
): {
  readonly planned: readonly ItemActionEntry<ArtistRow>[];
  readonly missingSongs: readonly number[];
  /** Each album's missing songs, in the albums' order. */
  readonly perAlbum: readonly (readonly number[])[];
  /** The Library songs of the collection the menu is about (none otherwise): what Fix Songs runs on. */
  readonly collectionSongs: readonly SongRow[];
  /** The account's collaborative playlists here. */
  readonly collaborations: ReadonlyMap<number, CollaborativePlaylist>;
  /** Fix Songs waits in its slot: the songs aren't read yet, or none is a file it can fix. */
  readonly fixWaiting: boolean;
} {
  const path = usePathname();
  // Opened over Now Playing, it stays over it: the page underneath isn't the one you're on.
  const [covered] = useState(isNowPlayingShown);
  const here = covered ? COVERED_PATH : path;
  const collaborations = useCollaborations(
    target.kind === "playlist" && target.readOnAction !== true,
  );
  const onlineLookups = useLyricsAndGenreLookupsEnabled();
  const ytMusic = useYtMusicEnabled();
  const download = useMissingSongDownloadStatus(onlyMissingSong(target));
  // YT Music songs among the items: whether each is a file by now, and who their artists are.
  const deferred = target.readOnAction === true;
  const streams = hasStreamedSongs(target);
  const loadedFind = useStreamedSongFinder(streams && !deferred);
  const find = deferred ? noMatch : loadedFind;
  const streamedArtists = useStreamedArtistContext(
    streams && !deferred,
    !deferred && (target.kind === "mixed" || (target.kind === "track" && target.items.length > 1))
      ? targetStreamedArtistNames(target)
      : undefined,
    covered,
  );
  const albumsRead = useAlbumsMissingSongs(
    !deferred && target.kind === "album" && albumMissingSongs === undefined
      ? target.items.map((album) => album.id)
      : [],
  );
  const perAlbum = albumMissingSongs ?? albumsRead;
  const missingSongs = useMemo(() => perAlbum.flat(), [perAlbum]);
  const statuses = useMissingSongDownloadStatuses(missingSongs);
  // One album's songs on their way: its menu's Pause or Resume Downloads (Core's `albumMenu`).
  const [onlyAlbum] = target.kind === "album" && target.items.length === 1 ? target.items : [];
  const albumDownloads = useDownloadGroupState(
    onlyAlbum === undefined ? null : downloadGroupKey(albumDownloadOrigin(onlyAlbum)),
    statuses.some(onItsWay),
  );
  // A menu that reads its songs itself (#1644) is given them once read: nothing reads them here.
  // Any other surface given none reads them, and keeps them current while it shows.
  const collectionSongs =
    useCollectionSongs(
      readFirst === undefined && !songsInSlot
        ? menuCollection(target, surface, onlineLookups)
        : null,
    ) ??
    readFirst ??
    NO_SONGS;
  const selected = onlineLookups && target.kind === "track" ? target.items : [];
  const missingSound = useMissingMenuSound(
    onlineLookups
      ? [
          ...collectionSongs.map((s) => s.id),
          ...selected.flatMap((item) => ("song" in item ? [item.song.id] : [])),
        ]
      : [],
    selected.flatMap((item) => ("ytSong" in item ? [item.ytSong.videoId] : [])),
    onlineLookups && target.kind === "playlist" ? target.items.map((item) => item.id) : [],
  );
  const songFacts = useMemo(() => collectionSongFacts(collectionSongs), [collectionSongs]);
  // Each album's share of [statuses], in the albums' order.
  const offsets = [0];
  for (const ids of perAlbum) offsets.push(offsets[offsets.length - 1]! + ids.length);
  const albumStatuses = (index: number) =>
    statuses.slice(offsets[index] ?? statuses.length, offsets[index + 1] ?? statuses.length);
  // Starred YT Music songs waiting for their files: their Favorite reads Remove from Favorites.
  const pending = useLiveFavoriteWithoutFileVideos(!deferred);
  // Disliked songs: their Dislike reads Remove dislike. A YT Music song the Library has is its song.
  const disliked = useDislikedSongs(!deferred && target.kind === "track");
  const markedFacts = withDislikes(
    target,
    targetFacts(target, favorites, find, pending),
    find,
    disliked,
  );
  const pinned = pinnedPlaylists.useValue();
  const facts = playlistFacts(target, markedFacts, collaborations, pinned);
  // One artist's menu reads Follow or Following (Core's `artistMenu`), as the follow store says.
  const [onlyArtist] =
    target.kind === "artist" && target.items.length === 1 && surface === "menu" ? target.items : [];
  const followed = useFollow(onlyArtist?.name ?? "") !== null && onlyArtist !== undefined;
  const planned = itemActions({
    kind: target.kind,
    ytMusic,
    items: (followed ? facts.map((item) => ({ ...item, followed })) : facts).map((item, index) =>
      item.missing === true
        ? { ...item, download }
        : target.kind === "album"
          ? {
              ...item,
              missingSongs: albumStatuses(index),
              downloads: albumDownloads ?? undefined,
              allDownloaded,
              songs: songFacts,
              songsUnread: songsInSlot,
            }
          : songsInSlot
            ? { ...item, songs: songFacts, songsUnread: true }
            : songFacts.length > 0
              ? { ...item, songs: songFacts }
              : item,
    ),
    surface,
    selectable,
    onlineLookups,
    missingSound,
    plays: target.plays !== undefined,
    here,
    streamedArtists,
    playing,
  });
  // In its slot, Fix Songs keeps its place (Core is told the songs are unread) and runs only
  // once they're read and one of them is a file it can fix.
  const fixWaiting =
    songsInSlot && !missingSound && (readFirst === undefined || !collectionFixable(songFacts));
  return { planned, missingSongs, perAlbum, collectionSongs, collaborations, fixWaiting };
}

/** A download queued, downloading or being saved: on its way. */
const onItsWay = (status: YtDownloadStatus | null): boolean =>
  status?.kind === "queued" || status?.kind === "downloading" || status?.kind === "saving";

/**
 * [facts] of a song target with whether each song is disliked, for its Dislike to read Remove
 * dislike. A YT Music song the Library has is its song.
 */
const withDislikes = (
  target: ActionItems,
  facts: readonly ActionItem[],
  find: FindInLibrary,
  disliked: DislikedSongs,
): readonly ActionItem[] =>
  facts.map((fact, index): ActionItem => {
    const item = target.kind === "track" ? target.items[index] : undefined;
    if (item === undefined || isUnsearchedTrack(item)) return fact;
    return {
      ...fact,
      disliked: isDisliked(
        disliked,
        isLibraryTrack(item)
          ? { id: item.song.id }
          : { id: find(item.ytSong)?.id, videoId: item.ytSong.videoId },
      ),
    };
  });

/** The album Go to Album opens and the artist Go to Artist opens in [planned], if any. */
const goToTargets = (
  planned: readonly ItemActionEntry<ArtistRow>[],
): { readonly goAlbumId: number | undefined; readonly goArtistId: number | undefined } => {
  let goAlbumId: number | undefined;
  let goArtistId: number | undefined;
  for (const entry of planned) {
    if (entry.action === "goToAlbum" && "albumId" in entry) goAlbumId = entry.albumId;
    if (entry.action === "goToArtist" && "artists" in entry && entry.artists.kind === "open")
      goArtistId = entry.artists.artistId;
  }
  return { goAlbumId, goArtistId };
};

/**
 * [facts] of a playlist target with whether each is pinned, and what its collaborative entries
 * need: whether the account owns it or is another member.
 */
const playlistFacts = (
  target: ActionItems,
  facts: readonly ActionItem[],
  collaborations: ReadonlyMap<number, CollaborativePlaylist>,
  pinned: readonly number[],
): readonly ActionItem[] => {
  if (target.kind !== "playlist") return facts;
  return facts.map((item, index) => {
    const playlist = target.items[index];
    if (playlist === undefined) return item;
    const collaboration = collaborations.get(playlist.id);
    return {
      ...item,
      pinned: pinned.includes(playlist.id),
      ...(collaboration === undefined
        ? {}
        : { collaboration: collaboration.owned ? "owner" : "member" }),
    };
  });
};

/**
 * [planned] as entries: each labelled, deleting ones in the destructive
 * colour, [press] giving what each does.
 */
const actionEntries = <A extends { readonly id: number; readonly name: string }>(
  planned: readonly ItemActionEntry<A>[],
  press: (entry: ItemActionEntry<A>) => () => void,
): ActionEntry[] => planned.map((entry) => actionEntry(entry, press(entry)));

/** One planned entry as shown: labelled, in the destructive colour if it deletes. */
const actionEntry = <A extends { readonly id: number; readonly name: string }>(
  entry: ItemActionEntry<A>,
  onPress: () => void,
): ActionEntry => ({
  action: entry.action,
  label: currentLocalisation().strings.itemActions.labels[entry.action],
  onPress,
  destructive: isDestructiveAction(entry.action),
});

/**
 * The entries to show for [target] (Core decides which), each wired to what it
 * does. [target] is resolved when an entry runs, so a bar can pass the
 * selection as it is at that moment.
 */
export function useItemActions(
  target: ActionItems,
  {
    surface,
    finish,
    onSelect,
    collectionSongs: readFirst,
    songsInSlot,
    albumMissingSongs,
    allDownloaded,
    playing,
  }: ActionOptions,
): readonly ActionEntry[] {
  const here = usePathname();
  const deferred = target.readOnAction === true;
  const favorites = useLiveFavoriteIds(!deferred);
  const find = useStreamedSongFinder(hasStreamedSongs(target) && !deferred);

  // [missingSongs]: the albums' missing songs, which their download entries act on.
  const { planned, missingSongs, perAlbum, collectionSongs, collaborations, fixWaiting } = usePlan(
    target,
    favorites,
    {
      surface,
      selectable: onSelect !== undefined,
      collectionSongs: readFirst,
      songsInSlot,
      albumMissingSongs,
      allDownloaded,
      playing,
    },
  );

  // Read ahead, so Go to Album / Go to Artist open header-first.
  const { goAlbumId, goArtistId } = goToTargets(planned);
  const links = useLinkRows(goAlbumId, goArtistId, !deferred);

  const context: PressContext = {
    target,
    surface,
    finish,
    onSelect,
    here,
    find,
    links,
    missingSongs,
    perAlbum,
    collectionSongs,
    collaborations,
  };
  const press = itemActionPress(context);
  return actionEntries(planned, (entry) => {
    if (!deferred || !SONG_ACTIONS.has(entry.action)) return press(entry);
    return () => {
      finish();
      void resolveSelectionTarget(target)
        .then(({ target: resolved, find: currentFind }) => {
          itemActionPress({ ...context, target: resolved, find: currentFind, finish: () => {} })(
            entry,
          )();
        })
        .catch((error: unknown) =>
          showError(currentLocalisation().strings.playbackText.couldntLoadTheSongs, error),
        );
    };
  }).map((entry) =>
    entry.action === "fixSongs" && fixWaiting
      ? { ...entry, waiting: true, onPress: waitingPress }
      : entry,
  );
}

/** A waiting entry's tap: it does nothing until its slot settles (#1644). */
const waitingPress = (): void => undefined;

/** What a song's menu planned from the stores as they are now (`planSongNow`) reads. */
export interface SongPlanOptions {
  readonly missingSound?: boolean;
  readonly selectable: boolean;
  readonly playing?: boolean | undefined;
  /** YT Music on in Settings (Magic Queue, Related); left out, Core's default. */
  readonly ytMusic?: boolean | undefined;
  /** A missing song's download is read: a swipe reads it only when it can run Download. */
  readonly downloads: boolean;
  /** The download jobs a caller follows; left out, the stored ones as they are now. */
  readonly downloadJobs?: YtDownloads | undefined;
  /** Streamed songs' artists are read: a swipe reads them only when it can run Go to Artist. */
  readonly streamedArtists: boolean;
  /** Starred YT Music songs waiting for their files; left out, none. */
  readonly pending?: ReadonlySet<string> | undefined;
  /** The menu starts a Magic Queue of its own (Core's `ownMagicQueue`). */
  readonly ownMagicQueue?: boolean | undefined;
  /** The stars and dislikes a caller follows; left out, the stores as they are now. */
  readonly marks?: SongMarks | undefined;
}

/** The stars and dislikes a song's menu marks, as a caller that follows them holds them. */
export interface SongMarks {
  readonly favorites: ReadonlySet<number>;
  readonly disliked: DislikedSongs;
}

/**
 * [target]'s song entries as its long-press menu plans them on the screen at [here] (Core's
 * `itemActions`), from the stores as they are now, unfollowed: the stars, the dislikes, a
 * missing song's download, streamed songs' artists and the Settings. A song's menu plans
 * with it as it opens and again at each tap (#1643); a row's swipe, as it runs.
 */
export const planSongNow = (
  target: ActionItems,
  here: string,
  find: FindInLibrary,
  options: SongPlanOptions,
): readonly ItemActionEntry<ArtistRow>[] =>
  itemActions(songMenuSubjectNow(target, here, find, options));

/**
 * What `planSongNow` hands Core's `itemActions`: [target]'s facts as the stores hold them now.
 * A list of thousands of songs keys it (Core's `songMenuKey`) and plans each key once (#2252).
 */
export const songMenuSubjectNow = (
  target: ActionItems,
  here: string,
  find: FindInLibrary,
  {
    selectable,
    playing,
    ytMusic,
    downloads,
    downloadJobs,
    streamedArtists,
    pending,
    ownMagicQueue,
    missingSound = false,
    marks,
  }: SongPlanOptions,
): ActionSubject<ArtistRow> => {
  const items = target.kind === "track" ? target.items : [];
  // As `usePlan` marks them.
  const facts = withDislikes(
    target,
    targetFacts(target, marks?.favorites ?? favoriteIdsNow(), find, pending),
    find,
    marks?.disliked ?? dislikedSongsNow(),
  );
  return {
    kind: "track",
    ...(ytMusic === undefined ? {} : { ytMusic }),
    items: downloads
      ? facts.map((fact, index): ActionItem => {
          const item = items[index];
          return fact.missing === true && item !== undefined && isLibraryTrack(item)
            ? { ...fact, download: missingSongDownloadStatusNow(item.song.id, downloadJobs) }
            : fact;
        })
      : facts,
    surface: "menu",
    selectable,
    onlineLookups: lyricsAndGenreLookupsEnabled(),
    missingSound,
    here,
    ytAlbumHere: ytAlbumPageHere(here),
    streamedArtists:
      streamedArtists && hasStreamedSongs(target) ? streamedArtistContextNow() : undefined,
    playing,
    ownMagicQueue,
  };
};

/**
 * The entries [target]'s song menu would open with now (`songMenuActions`), for a native host's
 * plan published ahead of the hold (#2253): Core's actions in order. It reads nothing ahead; a
 * chosen entry runs through `songMenuActions` at the tap.
 * [marks] are the stars and dislikes the caller follows, so its plan changes when they do.
 */
export const songMenuEntriesNow = (
  target: ActionItems,
  { onSelect, playing, magicQueue }: Omit<ActionOptions, "surface" | "collectionSongs" | "finish">,
  missingSound: boolean,
  marks: SongMarks,
): readonly { readonly action: ItemAction }[] => {
  const known = hasStreamedSongs(target) ? knownLibraryFinder() : null;
  return planSongNow(target, pathInSight(), known ?? noMatch, {
    missingSound,
    selectable: onSelect !== undefined,
    playing,
    ytMusic: ytMusicEnabled(),
    downloads: true,
    streamedArtists: true,
    pending: withoutFileVideosNow(),
    ownMagicQueue: magicQueue !== undefined,
    marks,
  }).map(({ action }) => ({ action }));
};

/** Whether [target]'s menu is one song's, worked out once as it opens (`songMenuActions`). */
export const isSongMenu = (target: ActionItems): boolean =>
  target.kind === "track" && target.items.length === 1 && target.readOnAction !== true;

const nothing = (): void => undefined;

/**
 * A song's long-press menu entries (a Library song, a missing one, a playlist's unsearched
 * entry), planned from memory once as it opens (#1643). Only marks switch in place (#3028),
 * so no entry joins, leaves or moves after its first frame. Each tap plans the
 * menu again from the state at that moment and runs its own entry as planned then
 * (`entriesOnce`), with the Library as read by then for a streamed song.
 */
export const songMenuActions = (
  target: ActionItems,
  { finish, onSelect, playing, magicQueue }: Omit<ActionOptions, "surface" | "collectionSongs">,
  missingSound = false,
  stillCurrent: () => boolean = () => true,
): readonly ActionEntry[] => {
  const streams = hasStreamedSongs(target);
  const options = (): SongPlanOptions => ({
    missingSound,
    selectable: onSelect !== undefined,
    playing,
    ytMusic: ytMusicEnabled(),
    downloads: true,
    streamedArtists: true,
    pending: withoutFileVideosNow(),
    ownMagicQueue: magicQueue !== undefined,
  });
  // A streamed song is the Library's song once the Library is read; until then it's none.
  const known = streams ? knownLibraryFinder() : null;
  if (streams && known === null) void currentLibraryFinder().catch(() => {});
  const openFind = known ?? noMatch;
  const planned = planSongNow(target, pathInSight(), openFind, options());
  // Read ahead, so Go to Album / Go to Artist open header-first.
  const { goAlbumId, goArtistId } = goToTargets(planned);
  const links = linkRowsAhead(goAlbumId, goArtistId);
  const once = entriesOnce<ItemActionEntry<ArtistRow>>({
    open: () => planned,
    unstarOnly: target.kind === "track" && target.items.some(isUnsearchedTrack),
    tap: () =>
      (streams ? currentLibraryFinder() : Promise.resolve(noMatch)).then((find) => {
        // A press acts on the open page itself (it leaves a deleted playlist's), covered or not.
        const here = currentPath();
        return {
          entries: planSongNow(target, pathInSight(), find, options()),
          run: (entry: ItemActionEntry<ArtistRow>) =>
            stillCurrent() &&
            itemActionPress({
              target,
              surface: "menu",
              finish: nothing,
              onSelect,
              magicQueue,
              here,
              find,
              links: links(),
            })(entry)(),
        };
      }),
    finish,
    failed: (error: unknown) =>
      void showError(currentLocalisation().strings.playbackText.couldntLoadTheSong, error),
  });
  const [only] = target.kind === "track" ? target.items : [];
  return once.map(({ entry: plannedEntry, press, reverse }) => {
    const entry = { ...actionEntry(plannedEntry, press), reverse };
    // Go to Album and Go to Artist say where they lead (#2377).
    const destination =
      target.items.length !== 1 ? undefined : trackDestination(plannedEntry, only);
    return destination === undefined ? entry : { ...entry, destination };
  });
};

/** A song's menu item as Release date takes it (a YT Music song the Library has by now too). */
const releaseSongOf = (item: TrackItem, find: FindInLibrary): ReleaseDateSong => {
  if (isLibraryTrack(item)) return libraryReleaseSong(item.song);
  if (isUnsearchedTrack(item)) return streamedReleaseSong(item.unsearched);
  return streamedReleaseSong(item.ytSong, find(item.ytSong));
};

/** A song's menu item as Song Details reads it (a YT Music song the Library has by now, as its). */
const detailedSongOf = (item: TrackItem, find: FindInLibrary): DetailedSong => {
  if (isLibraryTrack(item)) return { trackId: item.song.id };
  if (isUnsearchedTrack(item)) return { song: item.unsearched };
  return listedDetails(item.ytSong, find(item.ytSong));
};

const noMatch: FindInLibrary = () => null;

/** Starts the reads of [target]'s Song Details, when it's one song: called as its menu opens. */
export const prepareItemDetails = (target: ActionItems): void => {
  const [only, ...more] = target.kind === "track" ? target.items : [];
  if (only !== undefined && more.length === 0)
    void prepareSongDetails(detailedSongOf(only, knownLibraryFinder() ?? noMatch));
};
const SONG_ACTIONS: ReadonlySet<ItemAction> = new Set([
  "playNext",
  "addToQueue",
  "addToPlaylist",
  "favorite",
  "unfavorite",
  "dislike",
  "removeDislike",
  "download",
  "retryDownload",
]);

/** Acquire release tracks and current Library identities after the owner chooses an action. */
const resolveSelectionTarget = async (target: ActionItems) => {
  const entries = await targetEntries(target);
  const find = entries.some((entry) => entry.source === "stream")
    ? await currentLibraryFinder()
    : noMatch;
  return {
    find,
    target: tracksTarget(
      entries.map((entry) => {
        if (entry.source === "library") return { song: entry.track };
        if (entry.source === "unsearched") return { unsearched: entry.song };
        const track = find(entry.song);
        return track?.path == null ? { ytSong: entry.song } : { song: track };
      }),
    ),
  };
};

/** Where an entry runs: what `useItemActions` read for it, or what a row's swipe has at hand. */
export interface PressContext {
  readonly target: ActionItems;
  readonly surface: ActionSurface;
  /** A swipe runs a menu entry, but confirms its favorite as a swipe. */
  readonly favoriteSource?: FavoriteSource | undefined;
  /** Runs before an entry's action: the menu closes, the selection ends. */
  readonly finish: () => void;
  readonly onSelect?: (() => void) | undefined;
  /** Runs the Magic Queue entry instead of a Magic Queue from the target. */
  readonly magicQueue?: (() => void) | undefined;
  /** The current route. */
  readonly here: string;
  /** The Library song a YT Music song is by now, if any. */
  readonly find: FindInLibrary;
  /** The album and artist Go to opens, read ahead so their pages open header-first. */
  readonly links?: LinkRows | undefined;
  /** The albums' missing songs, all albums' in one list, and each album's. */
  readonly missingSongs?: readonly number[] | undefined;
  readonly perAlbum?: readonly (readonly number[])[] | undefined;
  /** The Library songs of the collection the menu is about: what Fix Songs runs on. */
  readonly collectionSongs?: readonly SongRow[] | undefined;
  /** The account's collaborative playlists here, by playlist id. */
  readonly collaborations?: ReadonlyMap<number, CollaborativePlaylist> | undefined;
}

const NO_LINKS: LinkRows = { album: null, artist: null };
const NO_IDS: readonly number[] = [];
const NO_COLLABORATIONS: ReadonlyMap<number, CollaborativePlaylist> = new Map();

/**
 * What each of [context]'s target's entries does, as the menu and the
 * selection bar run it; a song row's swipe runs its entry the same way.
 */
export const itemActionPress = ({
  target,
  surface,
  favoriteSource = surface,
  finish,
  onSelect,
  magicQueue,
  here,
  find,
  links = NO_LINKS,
  missingSongs = NO_IDS,
  perAlbum = [],
  collectionSongs = NO_SONGS,
  collaborations = NO_COLLABORATIONS,
}: PressContext): ((entry: ItemActionEntry<ArtistRow>) => () => void) => {
  const allTracks = target.kind === "track" ? target.items : [];
  const tracks = allTracks.filter(isLibraryTrack);
  // What acts on files (Delete, Fix Song) shows only when every song has one.
  const withFiles = tracks.flatMap(({ song }) => (songHasFile(song) ? [song] : []));
  // A YT Music song downloaded since it was checked is the Library's file now.
  const entriesNow = () =>
    targetEntries(target).then((entries) =>
      entries.map((entry): TargetEntry => {
        const track = entry.source === "stream" ? find(entry.song) : null;
        return track === null || !songHasFile(track) ? entry : { source: "library", track };
      }),
    );

  const prepareSongs = () => {
    if (target.kind === "track" || target.kind === "playlist") {
      void entriesNow()
        .then((entries) => {
          soundDemand.streams(
            entries.flatMap((entry) => (entry.source === "stream" ? [entry.song] : [])),
          );
          return fixSongs(
            entries.flatMap((entry) =>
              entry.source === "library" && songHasFile(entry.track) ? [entry.track] : [],
            ),
          );
        })
        .catch((error: unknown) =>
          showError(currentLocalisation().strings.playbackText.couldntLoadTheSongs, error),
        );
    } else void fixSongs(collectionSongs.filter(songHasFile));
  };
  const run = (action: () => void) => () => {
    finish();
    action();
  };

  /**
   * Go to Artist and Go to Album open a page under Now Playing when the card is over it (the
   * playing song's card, a Queue or Related row's), so the sheet leaves as the slots and the
   * artist line make it leave; else the page opens out of sight.
   */
  const link = (navigate: () => void) => run(() => leaveNowPlayingFor(navigate));

  /**
   * An action that asks first ([ask] passes on what runs once confirmed): in
   * selection, selection mode ends only once confirmed, so Cancel keeps it.
   */
  const asking = (
    action: ItemAction,
    ask: (onConfirm: (() => void) | undefined) => void,
  ): (() => void) =>
    surface === "selection" && confirmsFirst(action)
      ? () => ask(finish)
      : run(() => ask(undefined));

  // A playlist's YT Music entries join the queue streamed, while YT Music is on
  // (Core's `playlistPlayback`); other items are the Library's songs.
  const queue = (where: "playNext" | "addToQueue") =>
    run(() => {
      entriesNow()
        .then((entries) => {
          const play = playlistPlayback(entries, { ytMusic: ytMusicEnabled() });
          if (play === null) return;
          if (play.playback.kind === "mixed") void queueDiscoverSongs(play.playback.songs, where);
          else void (where === "playNext" ? playNext : addToQueue)(play.playback.tracks);
        })
        .catch((error: unknown) =>
          showError(currentLocalisation().strings.playbackText.couldntLoadTheSongs, error),
        );
    });

  const star = (on: boolean) =>
    run(() => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      // Favoriting never downloads: songs with no file here are only starred.
      void starSongs(
        {
          tracks: tracks.map(({ song }) => song),
          ytSongs: allTracks.flatMap((item) => ("ytSong" in item ? [item.ytSong] : [])),
          // Favorites' unsearched rows, which only unstar.
          withoutFile: allTracks.flatMap((item) =>
            isUnsearchedTrack(item) && item.favoriteId !== undefined ? [item.favoriteId] : [],
          ),
        },
        on,
        find,
        favoriteSource,
      );
    });

  // What the dislike changes besides (the star, the toast with Undo) is `dislikeSongs`'s.
  const dislike = (on: boolean) =>
    run(() => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      void dislikeSongs(
        {
          tracks: tracks.map(({ song }) => song),
          ytSongs: allTracks.flatMap((item) => ("ytSong" in item ? [item.ytSong] : [])),
        },
        on,
        find,
      ).catch(dislikeFailed);
    });

  const playlist = target.kind === "playlist" ? target.items[0] : undefined;
  const artist = target.kind === "artist" ? target.items[0] : undefined;
  const addTitle =
    surface === "menu"
      ? (targetHeading(target)?.title ?? targetCount(target))
      : targetCount(target);

  return (entry) => {
    switch (entry.action) {
      case "playNext":
        return queue("playNext");
      case "addToQueue":
        return queue("addToQueue");
      case "magicQueue":
        return run(() => {
          if (magicQueue !== undefined) {
            magicQueue();
            return;
          }
          const [only] = allTracks;
          // The playing streamed song's card, as `YtSongActions` starts it from its other menus.
          if (allTracks.length === 1 && only !== undefined && "ytSong" in only) {
            startMagicQueueFromStream(only.ytSong, find(only.ytSong), "menu");
            return;
          }
          const seed = magicSeed(target);
          if (seed === null) return;
          runMagicQueueStart(
            Effect.flatMap(Effect.tryPromise(entriesNow), (entries) =>
              startMagicQueue(
                seed,
                entries.flatMap((song) => (song.source === "library" ? [song.track] : [])),
                entries.flatMap((song) => (song.source === "stream" ? [song.song] : [])),
                undefined,
                { startedFrom: "menu" },
              ),
            ),
          );
        });
      case "addToPlaylist":
        return run(() =>
          openAddToPlaylist({
            title: addTitle,
            songs: () => entriesNow().then(toPlaylistSongs),
            markSongs: targetMarkSongs(target),
            cover: allTracks.length === 1 ? trackCover(allTracks[0]!) : undefined,
          }),
        );
      case "favorite":
        return star(true);
      case "unfavorite":
        return star(false);
      case "dislike":
        return dislike(true);
      case "removeDislike":
        return dislike(false);
      case "removeFromPlaylist":
        return run(() => {
          const places = allTracks.flatMap(({ playlistItem }) => playlistItem ?? []);
          for (const { playlistId, itemIds } of playlistRemovals(places)) {
            removePlaylistItems(playlistId, itemIds).catch((error: unknown) =>
              showError(currentLocalisation().strings.playbackText.couldntRemoveTheSongs, error),
            );
          }
        });
      case "takeOut":
        return run(() => {
          for (const item of tracks)
            if (item.smartPlaylist !== undefined) void takeOutOfSmartPlaylist(item.smartPlaylist);
        });
      case "removeFromQueue":
        return run(
          () => void removeQueueEntries(allTracks.flatMap(({ queueKey }) => queueKey ?? [])),
        );
      case "removeFromHistory":
        return run(() => void removePlaysWithUndo(target.plays ?? []));
      case "goToAlbum": {
        if ("album" in entry) {
          const { album } = entry;
          return link(() => {
            const [only] = allTracks;
            if (only !== undefined && "ytSong" in only) openStreamedSongAlbum(only.ytSong, album);
          });
        }
        const { albumId } = entry;
        return link(() => openAlbum(albumId, links.album));
      }
      case "goToArtist":
        return goToArtistPress(entry, {
          begin: () => beginTiming("goToArtist", "Artist"),
          run: link,
          follow: (artists) => followArtistLink(artists, links.artist),
          followStreamed: followStreamedArtistLink,
        });
      case "follow":
      case "following":
        // The follow card, where following is set or changed: the menu closes first.
        return () => artist !== undefined && followMenuPress(artist, finish);
      case "pinPlaylist":
      case "unpinPlaylist":
        return run(
          () =>
            playlist !== undefined &&
            setPlaylistPinned(playlist.id, entry.action === "pinPlaylist"),
        );
      case "renamePlaylist":
        return run(() => playlist !== undefined && void renamePlaylistFlow(playlist));
      case "changeImage":
        return run(() => playlist !== undefined && void changePlaylistImageFlow(playlist));
      case "adjustImage":
        return run(() => playlist !== undefined && void adjustPlaylistImageFlow(playlist));
      case "removeImage":
        return run(() => playlist !== undefined && void removePlaylistImageFlow(playlist));
      case "deletePlaylist":
      case "deletePlaylists": {
        // A collaborative playlist's question says its other members keep a copy.
        const playlists = (target.kind === "playlist" ? target.items : []).map((each) => ({
          ...each,
          otherMembers: otherMembers(collaborations.get(each.id)),
        }));
        const onDeleted = () => {
          // Leave a playlist's screen once it's gone.
          if (playlists.some(({ id }) => isDetailPath(here, "playlist", id))) router.back();
        };
        return asking(entry.action, (onConfirm) => {
          void confirmDeletePlaylists(playlists, { onConfirm, onDeleted });
        });
      }
      // A collaborative playlist's entries (docs/spec.md, Collaborative playlists, The menu).
      case "makeCollaborative":
        return run(() => playlist !== undefined && void makeCollaborativeFlow(playlist));
      case "collaboration":
        return run(() => playlist !== undefined && openCollaboration(playlist.id));
      case "leavePlaylist":
        return asking(entry.action, (onConfirm) => {
          if (playlist === undefined) return;
          void leavePlaylistFlow(
            playlist,
            () => {
              // Leave the playlist's screen once it's gone from the Library.
              if (isDetailPath(here, "playlist", playlist.id)) router.back();
            },
            onConfirm,
          );
        });
      case "fixSong":
      case "fixSongs":
        return run(prepareSongs);
      case "releaseDate":
        return run(() => {
          const [only] = allTracks;
          if (only !== undefined) openReleaseDate(releaseSongOf(only, find));
        });
      case "editSong":
        return run(() => {
          const [only] = allTracks;
          if (only === undefined) return;
          const file = isLibraryTrack(only)
            ? only.song
            : isUnsearchedTrack(only)
              ? null
              : find(only.ytSong);
          openSongDetails({
            detailed: detailedSongOf(only, find),
            release: releaseSongOf(only, find),
            path: file?.path ?? null,
            fix: entry.edits.includes("fixSong") ? prepareSongs : null,
          });
        });
      case "share":
        // A playlist goes out as a playlist on another service (#483); one song, as a card on
        // the song share sheet: a Library song, a YT Music one or an unsearched entry (#481).
        if (playlist !== undefined) return run(() => openSharePlaylist(playlist));
        return run(() => {
          const [only] = allTracks;
          if (only === undefined) return;
          if (isLibraryTrack(only)) shareLibrarySong(only.song);
          else shareStreamedSong(isUnsearchedTrack(only) ? only.unsearched : only.ytSong);
        });
      case "select":
        return run(() => onSelect?.());
      case "delete":
        return asking(entry.action, (onConfirm) => {
          void confirmDeleteSongs(withFiles, { onConfirm });
        });
      case "download":
      case "retryDownload":
        // Missing songs download into their Library entries; YT Music songs
        // the Library doesn't have yet download as new songs, and an
        // unsearched one as the job that searches it first.
        return run(() => {
          const missing: number[] = [];
          for (const item of allTracks) {
            if (isLibraryTrack(item)) {
              if (!songHasFile(item.song)) missing.push(item.song.id);
              continue;
            }
            const ytSong = isUnsearchedTrack(item)
              ? unsearchedSongJob(item.unsearched)
              : item.ytSong;
            const song = find(ytSong);
            if (song === null) downloadYtSong(ytSong);
            else if (!songHasFile(song)) missing.push(song.id);
          }
          if (missing.length > 0) downloadMissingSongs(missing);
        });
      case "cancelDownload":
        return run(() => {
          cancelMissingSongDownloads([
            ...(target.kind === "album" ? missingSongs : []),
            ...tracks.map(({ song }) => song.id),
          ]);
        });
      // One album's missing songs on their way: its download group's Pause or Resume (#1475).
      case "pauseDownloads":
      case "resumeDownloads": {
        const resume = entry.action === "resumeDownloads";
        return run(() => {
          const [album] = target.kind === "album" ? target.items : [];
          if (album !== undefined)
            toggleDownloadGroup(downloadGroupKey(albumDownloadOrigin(album)), resume);
        });
      }
      case "removeDownloads":
        return run(() => {
          const [album] = target.kind === "album" ? target.items : [];
          if (album !== undefined)
            void removeListDownloads({ kind: "album", id: album.id }, "album");
        });
      // An album's missing songs, as Settings' Download All does them; each album's remember it.
      case "downloadMissingSongs":
      case "retryFailed":
        return run(() => {
          if (target.kind !== "album") return;
          const action = entry.action === "retryFailed" ? "retryFailed" : "downloadAll";
          target.items.forEach((album, index) => {
            const trackIds = perAlbum[index] ?? [];
            if (trackIds.length === 0) return;
            runMissingSongsDownloadAction(action, trackIds, albumDownloadOrigin(album));
          });
        });
      // The playing song's card: Party Requests' start card, or the party's QR code (#48).
      case "partyRequests":
        return run(openParty);
      // The playing song's card: Now Playing on the Related view, as its slot shows it.
      case "related":
        return run(openRelated);
      case "removeFromLibrary": {
        const songs = tracks.map(({ song }) => song);
        return asking(entry.action, (onConfirm) => {
          void confirmRemoveSongs(songs, { onConfirm });
        });
      }
    }
  };
};
