import { RADIUS } from "@wave/core";
import { beginTiming } from "@/lib/timing";
import { currentLocalisation } from "@/localisation/localisation";
import {
  streamedArtistLink,
  shownSwipeEntry,
  swipesChoose,
  ytSongCredit,
  ytSongMenu,
  type YtDownloadStatus,
  type YtDownloads,
  type SwipeSettings,
  type FavoriteSource,
  type PlaylistPlace,
  type PlaylistSong,
  type RowMenuAction,
  type StreamedArtistLink,
  type YtDownloadAction,
  type YtSongActionOptions,
  type SongEditEntry,
} from "@wave/core";
import * as Haptics from "expo-haptics";

import { Artwork } from "@/catalog/Artwork";
import { CELL } from "@/catalog/grid";
import { followStreamedArtistLink } from "@/library/ArtistChoice";
import { ytSongStarredNow } from "@/library/favorites";
import { dislikeFailed, dislikeSongs, ytSongDislikedNow } from "@/library/dislikeSongs";
import { starSongs } from "@/library/starSongs";
import { openReleaseDate, releaseDateMenuLabel } from "@/library/ReleaseDateSheet";
import { openSongEdits } from "@/library/SongEdits";
import { streamedReleaseSong } from "@/library/releaseSong";
import type { ArtistRow } from "@wave/client";
import { openAddToPlaylist } from "@/library/PlaylistSheets";
import { removePlaylistEntry } from "@/library/playlists";
import { currentPath } from "@/library/routes";
import { readMenuSound } from "@/library/findLyricsAndGenre";
import { lyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";
import { soundDemand } from "@/dj/soundDemand";
import { readSongStates, songStatesRead } from "@/library/songStates";
import { pressedMenuAllowed, pressedRect } from "@/motion/pressedRect";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { MenuChoices, type MenuChoice } from "@/overlay/MenuChoices";
import { ytSongDestination } from "@/playback/menuDestinations";
import { menuSheet } from "@/overlay/menuSheet";
import { followUp, openOverlay } from "@/overlay/overlay";
import { entriesOnce } from "@/playback/menuOnce";
import { addYtToQueue, playYtNext } from "@/playback/actions";
import { startMagicQueueFromStream } from "@/playback/magicQueueStart";
import type { MenuOptions } from "@/playback/ActionsMenu";
import type { RowSwipeOptions } from "@/playback/rowSwipe";
import { showError } from "@/overlay/alert";
import { openRelated } from "@/nowPlaying/openRelated";
import { openSleepTimer } from "@/nowPlaying/SleepTimer";
import { closeNowPlayingForLink, isNowPlayingShown } from "@/nowPlaying/sheet";
import { swipeSettingsNow } from "@/settings/swipeActions";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { shareStreamedSong } from "@/share/songShare";

import { currentLibraryFinder, knownLibraryFinder, type FindInLibrary } from "./libraryFinder";
import { openYtAlbum, ytAlbumPageHere } from "./routes";
import { streamedArtistContextNow } from "./streamedArtist";
import { cancelYtDownload, downloadYtSong, ytDownloadStatusNow } from "./YtDownloads";

/** Where the menu was opened: a playlist's entry offers Remove from Playlist. */
export interface YtSongMenuOptions extends MenuOptions {
  readonly playlistItem?: PlaylistPlace | undefined;
}

/**
 * Opens a YT Music song's long-press menu as a sheet: Play Next, Add to Queue, Add to
 * Playlist, Favorite or Remove from Favorites (a star means downloaded: Favorite queues its
 * download) and Share as cards, then Remove from Playlist for a playlist's entry, Go to Album
 * and Go to Artist (Core's `ytSongActions`), then Download, or Cancel Download / Retry
 * Download while one is on its way or has failed; Dislike, Release Date and Select wait
 * behind More (Core's `menuLayout`). Go to Artist is there from its first frame; unread names resolve only on its tap.
 */
export const openYtSongActions = (song: NativeYtSong, options: YtSongMenuOptions = {}): void => {
  const anchor = pressedRect();
  const allowed = pressedMenuAllowed();
  // The row stays highlighted meanwhile: the card opens inside the follow-up, once the stars
  // and dislikes it plans from have been read.
  void followUp(() =>
    Promise.all([
      lyricsAndGenreLookupsEnabled() ? readMenuSound([], [song.videoId]) : false,
      songStatesRead() ? undefined : readSongStates(),
    ]).then(([missingSound]) => {
      if (!allowed()) return;
      // The card's close, given once it renders (its `render` runs once per open).
      let close: () => void = nothing;
      const menu = ytSongMenuOnce(song, options, () => close(), missingSound);
      openOverlay({
        label: song.title,
        anchor,
        sheet: true,
        keepsContent: true,
        render: (closeCard) => {
          close = closeCard;
          return (
            <YtSongActionsMenu
              song={song}
              menu={menu}
              extraEntries={options.extraEntries}
              close={closeCard}
            />
          );
        },
      });
    }),
  );
};

/** One entry: joining the queue or a playlist, going to the album or artist, or a download entry. */
type Entry =
  | (SongEditEntry & { readonly kind: "edit" })
  | {
      readonly kind: "queue";
      readonly action:
        | "playNext"
        | "addToQueue"
        | "magicQueue"
        | "addToPlaylist"
        | "removeFromPlaylist"
        | "fixSong"
        | "releaseDate"
        | "share"
        | "select"
        | "partyRequests"
        | "sleepTimer"
        | "related";
    }
  | { readonly kind: "album"; readonly action: "goToAlbum"; readonly album: string }
  | {
      readonly kind: "artist";
      readonly action: "goToArtist";
      readonly artists: StreamedArtistLink<ArtistRow>;
    }
  | { readonly kind: "download"; readonly action: YtDownloadAction }
  | { readonly kind: "star"; readonly action: "favorite" | "unfavorite" }
  | { readonly kind: "dislike"; readonly action: "dislike" | "removeDislike" };

const menuEntries = (
  artists: StreamedArtistLink<ArtistRow> | undefined,
  options: YtSongActionOptions,
  download: YtDownloadStatus | null,
  inLibrary: boolean,
): Entry[] =>
  ytSongMenu(artists, options, download, inLibrary).map((entry): Entry => {
    switch (entry.action) {
      case "editSong":
        return { ...entry, kind: "edit" };
      case "goToAlbum":
        return { kind: "album", action: entry.action, album: entry.album };
      case "goToArtist":
        return { kind: "artist", action: entry.action, artists: entry.artists };
      case "favorite":
      case "unfavorite":
        return { kind: "star", action: entry.action };
      case "dislike":
      case "removeDislike":
        return { kind: "dislike", action: entry.action };
      case "download":
      case "cancelDownload":
      case "retryDownload":
        return { kind: "download", action: entry.action };
      default:
        return { kind: "queue", action: entry.action };
    }
  });

/** What a YT Music song's menu or swipe plans from, besides the stores as they are now. */
interface YtSongPlan {
  readonly missingSound?: boolean;
  readonly playlistItem: PlaylistPlace | undefined;
  readonly selectable: boolean;
  readonly playing?: boolean | undefined;
  readonly ytMusic: boolean;
  /** Its artists' link; left out, no Go to Artist. */
  readonly artists: StreamedArtistLink<ArtistRow> | undefined;
  /** Its download entries are planned (a swipe plans them only when it can run Download). */
  readonly downloads: boolean;
}

/**
 * [song]'s entries planned from the stores as they are now, unfollowed: its star and dislike
 * (as the Library song it is by now too), its download, and the route at [at]. A song's menu
 * plans with it as it opens and again at each tap (#1643); a row's swipe, as it runs.
 */
const ytSongPlanNow = (
  song: NativeYtSong,
  plan: YtSongPlan,
  find: FindInLibrary,
  at: string,
  inLibrary: boolean,
): Entry[] => {
  const entries = menuEntries(
    plan.artists,
    ytSongOptionsNow(song, plan, find, at),
    ytDownloadStatusNow(song.videoId),
    inLibrary,
  );
  return plan.downloads ? entries : entries.filter(({ kind }) => kind !== "download");
};

/** [song]'s menu options from the stores as they are now (`ytSongPlanNow`). */
const ytSongOptionsNow = (
  song: NativeYtSong,
  { playlistItem, selectable, playing, ytMusic, missingSound = false }: YtSongPlan,
  find: FindInLibrary,
  at: string,
): YtSongActionOptions => ({
  missingSound: missingSound && lyricsAndGenreLookupsEnabled(),
  inPlaylist: playlistItem !== undefined,
  favorite: ytSongStarredNow(song.videoId, find(song)),
  disliked: ytSongDislikedNow(song.videoId, find(song)),
  album: song.albumId,
  // Go to Album leaves out the YT Music album page you're on.
  ytAlbumHere: ytAlbumPageHere(at),
  ytMusic,
  selectable,
  playing,
});

/**
 * What [song]'s menu would open with now, as Core's `ytSongMenu` takes it: `openYtSongActions`'s
 * plan, for a list of thousands of rows that keys it (Core's `ytSongMenuKey`) and plans each key
 * once (#2252). [find] is the Library as read so far (null before its first read: the song then
 * counts as the Library's, as the menu opens it).
 */
export const ytSongMenuInputsNow = (
  song: NativeYtSong,
  { playlistItem, onSelect }: YtSongMenuOptions,
  find: FindInLibrary | null,
  missingSound: boolean,
  jobs?: YtDownloads,
): {
  readonly artists: StreamedArtistLink<ArtistRow> | undefined;
  readonly options: YtSongActionOptions;
  readonly download: YtDownloadStatus | null;
  readonly inLibrary: boolean;
} => {
  const artists = streamedArtistLink(song.artists ?? [], streamedArtistContextNow());
  const plan: YtSongPlan = {
    missingSound,
    playlistItem,
    selectable: onSelect !== undefined,
    ytMusic: ytMusicEnabled(),
    artists,
    downloads: true,
  };
  return {
    artists,
    options: ytSongOptionsNow(song, plan, find ?? (() => null), currentPath()),
    download: ytDownloadStatusNow(song.videoId, jobs),
    inLibrary: find === null || find(song) !== null,
  };
};

/** A YT Music song's menu, planned once as it opens: its entries in order, and their taps. */
interface YtSongMenu {
  readonly entries: readonly MenuChoice[];
  /** YT Music on as it opened: the artwork is YouTube's only then. */
  readonly ytMusic: boolean;
}

const nothing = (): void => undefined;

/**
 * [song]'s menu worked out once, from what's in memory as it opens (#1643): nothing it shows
 * follows a store, so no entry joins, leaves or moves after its first frame. Until the Library
 * is first read a streamed song is none of its songs, and taken as in it, so Download never
 * shows only to go away. Each tap plans the menu again from the state then, with the Library
 * read, and runs its own entry as planned then (`entriesOnce`).
 */
const ytSongMenuOnce = (
  song: NativeYtSong,
  { playlistItem, onSelect, playing, magicQueue }: YtSongMenuOptions,
  finish: () => void,
  missingSound: boolean,
): YtSongMenu => {
  // A playlist's entry opens this menu with YT Music off too: then nothing is asked of YouTube.
  const ytMusic = ytMusicEnabled();
  const plan = (artists: StreamedArtistLink<ArtistRow> | undefined): YtSongPlan => ({
    missingSound,
    playlistItem,
    selectable: onSelect !== undefined,
    playing,
    ytMusic,
    artists,
    downloads: true,
  });
  // Its artists open integrated: their Library page, else the YouTube Music artist page. Kept
  // as the menu opened with them, so Go to Artist runs as it was shown.
  const artists = streamedArtistLink(song.artists ?? [], streamedArtistContextNow());
  const known = knownLibraryFinder();
  if (known === null) void currentLibraryFinder().catch(() => {});
  const openFind: FindInLibrary = known ?? (() => null);
  const inLibrary = known === null || known(song) !== null;
  const planned = ytSongPlanNow(song, plan(artists), openFind, currentPath(), inLibrary);
  const once = entriesOnce<Entry>({
    open: () => planned,
    tap: () =>
      currentLibraryFinder().then((find) => ({
        entries: ytSongPlanNow(song, plan(artists), find, currentPath(), find(song) !== null),
        run: (entry: Entry) =>
          run(entry, song, { find, playlistItem, onSelect, magicQueue }, "menu"),
      })),
    finish,
    failed: (error: unknown) =>
      showError(currentLocalisation().strings.playbackText.couldntLoadTheSong, error),
  });
  const press = (entry: Entry) => once.find((one) => one.entry === entry)?.press ?? nothing;
  // The sheet lays them out as cards, list and More (`menuSheet`).
  return {
    entries: planned.map((entry): MenuChoice => {
      // Go to Album and Go to Artist say where they lead (#2377).
      const destination = ytSongDestination(entry, song);
      return {
        action: entry.action,
        label: label(entry, song, openFind),
        onPress: press(entry),
        ...(destination === undefined ? {} : { destination }),
      };
    }),
    ytMusic,
  };
};

/**
 * [song]'s menu entries as `openYtSongActions` would open them now, each running as planned at
 * its tap: a native host's plan is published from them ahead of the hold (#2253), and the
 * chosen one runs from a fresh call.
 */
export const ytSongMenuChoices = (
  song: NativeYtSong,
  options: YtSongMenuOptions,
  missingSound = false,
): readonly MenuChoice[] => ytSongMenuOnce(song, options, nothing, missingSound).entries;

/**
 * The entry's label in the app's language (the menu is built as it opens); Release Date says
 * the date [song] has.
 */
const label = (entry: Entry, song: NativeYtSong, find: FindInLibrary): string =>
  entry.action === "releaseDate"
    ? releaseDateMenuLabel(streamedReleaseSong(song, find(song)))
    : currentLocalisation().strings.itemActions.labels[entry.action];

/** What [song] joins a playlist as: the Library's song when it has it, else the stream. */
const playlistSong = (song: NativeYtSong, find: FindInLibrary): PlaylistSong => {
  const track = find(song);
  return track === null ? { source: "stream", song } : { source: "library", trackId: track.id };
};

/** Where the menu acts: the Library finder, and what its list gave it (`YtSongMenuOptions`). */
interface MenuPlace {
  readonly find: FindInLibrary;
  readonly playlistItem: PlaylistPlace | undefined;
  readonly onSelect: (() => void) | undefined;
  /** Runs Magic Queue instead of a Magic Queue from the song (`MenuOptions.magicQueue`). */
  readonly magicQueue?: (() => void) | undefined;
}

/**
 * A page this menu opens from over Now Playing (a Queue or Related row's) opens under it, so the
 * sheet leaves as the slots and the artist line make it leave; else the page opens out of sight.
 */
const leaveNowPlayingFor = (navigate: () => void): void =>
  isNowPlayingShown() ? closeNowPlayingForLink(navigate) : navigate();

const run = (
  entry: Entry,
  song: NativeYtSong,
  { find, playlistItem, onSelect, magicQueue }: MenuPlace,
  source: FavoriteSource,
): void => {
  if (entry.kind === "album") {
    // The page heads with what the song knows of its album until the page is read.
    const { album } = entry;
    leaveNowPlayingFor(() =>
      openYtAlbum(album, { title: song.album ?? "", line: "", artworkUrl: song.artworkUrl }),
    );
    return;
  }
  if (entry.kind === "artist") {
    beginTiming("goToArtist", "Artist");
    const { artists } = entry;
    leaveNowPlayingFor(() => followStreamedArtistLink(artists));
    return;
  }
  if (entry.kind === "star") {
    // Favoriting never downloads: the song becomes a favorite without a file.
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void starSongs({ tracks: [], ytSongs: [song] }, entry.action === "favorite", find, source);
    return;
  }
  if (entry.kind === "dislike") {
    // Kept by its video, or as the Library's song it is by now; the toast offers Undo.
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void dislikeSongs({ tracks: [], ytSongs: [song] }, entry.action === "dislike", find).catch(
      dislikeFailed,
    );
    return;
  }
  switch (entry.action) {
    case "fixSong":
      soundDemand.streams([song]);
      return;
    case "editSong":
      openSongEdits(streamedReleaseSong(song, find(song)), entry.edits, () =>
        soundDemand.streams([song]),
      );
      return;
    case "playNext":
      void playYtNext([song]);
      return;
    case "addToQueue":
      void addYtToQueue([song]);
      return;
    case "magicQueue":
      if (magicQueue !== undefined) magicQueue();
      else startMagicQueueFromStream(song, find(song));
      return;
    case "addToPlaylist":
      openAddToPlaylist({
        title: song.title,
        songs: () => Promise.resolve([playlistSong(song, find)]),
      });
      return;
    case "removeFromPlaylist":
      if (playlistItem !== undefined) removePlaylistEntry(playlistItem);
      return;
    case "download":
    case "retryDownload":
      downloadYtSong(song);
      return;
    case "cancelDownload":
      cancelYtDownload(song.videoId);
      return;
    case "releaseDate":
      openReleaseDate(streamedReleaseSong(song, find(song)));
      return;
    case "share":
      // The song share sheet, with YouTube's cover cached on the phone.
      shareStreamedSong(song);
      return;
    case "select":
      onSelect?.();
      return;
    // The playing song's card: the timer menu, as the Sleep timer slot's button opens it.
    case "partyRequests": if(typeof window !== "undefined") window.location.assign("/party.html?state=start"); return;
    case "sleepTimer":
      openSleepTimer();
      return;
    // The playing song's card: Now Playing on the Related view, as its slot shows it.
    case "related":
      openRelated();
      return;
  }
};

/**
 * The menu's sheet: the song as its row shows it, then its entries, like a Library song's menu. Its [menu] was worked out as it opened
 * (`ytSongMenuOnce`): it reads nothing and follows nothing while it shows.
 */
function YtSongActionsMenu({
  song,
  menu,
  extraEntries = [],
  close,
}: {
  song: NativeYtSong;
  menu: YtSongMenu;
  extraEntries?: readonly MenuChoice[] | undefined;
  close: () => void;
}) {
  return (
    <>
      <CardHeading>
        <Artwork
          uri={menu.ytMusic ? (song.artworkUrl ?? undefined) : undefined}
          size={CELL * 5}
          radius={RADIUS.row}
        />
        <CardHeadingLines title={song.title} subtitle={ytSongCredit(song)} />
      </CardHeading>
      <MenuChoices
        {...menuSheet("ytSong", [
          ...menu.entries,
          ...extraEntries.map((entry) => ({
            ...entry,
            onPress: () => {
              close();
              entry.onPress();
            },
          })),
        ])}
      />
    </>
  );
}

/**
 * Whether [song]'s menu, planned now, has Go to Album and Go to Artist: Recognize's card and a
 * Genius result's menu offer them only then, so neither runs into nothing (#1845). Neither
 * depends on the Library, so this plans without reading it.
 */
export const ytSongGoToNow = (song: NativeYtSong): { album: boolean; artist: boolean } => {
  const artists = streamedArtistLink(song.artists ?? [], streamedArtistContextNow());
  const entries = ytSongPlanNow(
    song,
    {
      playlistItem: undefined,
      selectable: false,
      ytMusic: ytMusicEnabled(),
      artists,
      downloads: false,
    },
    () => null,
    currentPath(),
    false,
  );
  return {
    album: entries.some(({ action }) => action === "goToAlbum"),
    artist: entries.some(({ action }) => action === "goToArtist"),
  };
};

/**
 * Runs [song]'s menu entry for [action] as its long-press menu would, planned now with the
 * Library read and its artists' link: Recognize's card and a Genius result's menu run a YT
 * Music song's entries this way (#1845). Nothing when the menu has no such entry now.
 */
export const runYtSongAction = (song: NativeYtSong, action: RowMenuAction): void => {
  const ytMusic = ytMusicEnabled();
  const artists = streamedArtistLink(song.artists ?? [], streamedArtistContextNow());
  currentLibraryFinder()
    .then((find) => {
      const entry = ytSongPlanNow(
        song,
        { playlistItem: undefined, selectable: false, ytMusic, artists, downloads: true },
        find,
        currentPath(),
        find(song) !== null,
      ).find((planned) => planned.action === action);
      if (entry !== undefined)
        run(entry, song, { find, playlistItem: undefined, onSelect: undefined }, "menu");
    })
    .catch((error: unknown) =>
      showError(currentLocalisation().strings.playbackText.couldntLoadTheSong, error),
    );
};

/**
 * Runs the swipe a shared song-list row showed ([shown]): the menu is planned
 * again with the current route and stars, and its entry for [shown] runs.
 * Now Playing's Magic Queue slot runs the playing streamed song's entry here too.
 */
export const runYtSongSwipe = (
  song: NativeYtSong,
  shown: RowMenuAction,
  options: RowSwipeOptions = {},
): void => {
  const settings = swipeSettingsNow();
  const ytMusic = ytMusicEnabled();
  const { playlistItem } = options;

  const entriesWith = (find: FindInLibrary, at: string, inLibrary: boolean) =>
    ytSongSwipeEntries(song, options, settings, ytMusic, find, at, inLibrary);

  if (shown === "goToArtist") {
    const artistEntry = shownSwipeEntry(
      entriesWith(() => null, currentPath(), false),
      shown,
    );
    if (artistEntry !== undefined)
      run(artistEntry, song, { find: () => null, playlistItem, onSelect: undefined }, "swipe");
    return;
  }
  currentLibraryFinder()
    .then((find) => {
      const entry = shownSwipeEntry(entriesWith(find, currentPath(), find(song) !== null), shown);
      if (entry !== undefined)
        run(entry, song, { find, playlistItem, onSelect: undefined }, "swipe");
    })
    .catch((error: unknown) =>
      showError(currentLocalisation().strings.playbackText.couldntLoadTheSong, error),
    );
};

const ytSongSwipeEntries = (
  song: NativeYtSong,
  { playlistItem }: RowSwipeOptions,
  settings: SwipeSettings,
  ytMusic: boolean,
  find: FindInLibrary,
  at: string,
  inLibrary: boolean,
): Entry[] => {
  const artists = swipesChoose(settings, "goToArtist") ? streamedArtistContextNow() : undefined;
  return ytSongPlanNow(
    song,
    {
      playlistItem,
      selectable: false,
      ytMusic,
      artists: artists === undefined ? undefined : streamedArtistLink(song.artists ?? [], artists),
      downloads: swipesChoose(settings, "download"),
    },
    find,
    at,
    inLibrary,
  );
};
