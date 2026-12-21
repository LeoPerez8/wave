import { largeCoverRadius } from "@wave/core";
import type { LegendListRef } from "@legendapp/list/react-native";
import IconCircleCheck from "@tabler/icons-react-native/IconCircleCheck";
import IconCloudOff from "@tabler/icons-react-native/IconCloudOff";
import IconDownload from "@tabler/icons-react-native/IconDownload";
import IconRefresh from "@tabler/icons-react-native/IconRefresh";
import IconWifiOff from "@tabler/icons-react-native/IconWifiOff";
import IconX from "@tabler/icons-react-native/IconX";
import {
  catalogueOf,
  discoverSongs,
  discoverTrackId,
  joinArtists,
  streamedArtistLink,
  ytAlbumDownloadButton,
  ytAlbumSongs,
  ytPlaylistDownloadButton,
  ytPlaylistRestLine,
  type AppLanguage,
  type Catalogue,
  type MixedSong,
  type PlaylistItem,
  type QueueContext,
  type YtListDownloadButtonState,
  type YtPlaylistRest,
  type YtQuietReason,
  listDuration,
} from "@wave/core";
import { useLocalisation } from "@/localisation/localisation";
import {
  downloadGroupKey,
  FAVORITES_ORIGIN,
  favoritesDownloadButton,
  type DownloadOrigin,
  type FavoritesDownloadEntry,
} from "@wave/core";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { Text } from "@/components/Text";

import { useListScroll } from "@/lib/useListScroll";
import { usePositions } from "@/lib/usePositions";
import { AlbumBackCover } from "@/catalog/AlbumBackCover";
import { Artwork } from "@/catalog/Artwork";
import { CELL, grid } from "@/catalog/grid";
import {
  HeadActionButton,
  LineWithActions,
  PlayShuffle,
  type HeadAction,
} from "@/catalog/PlayShuffle";
import {
  HiddenSkeletonBox,
  HiddenSkeletonLine,
  PlayShuffleSkeleton,
  TrackSkeletons,
} from "@/catalog/Skeletons";
import { useChromeInset } from "@/chrome/chrome";
import {
  CompactTitleFrame,
  CompactTitleHead,
  CompactTitleMark,
  useCompactTitleList,
} from "@/components/CompactTitle";
import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { TextButton } from "@/components/TextButton";
import { followStreamedArtistLink } from "@/library/ArtistChoice";
import { entryText, FindFrame, FindHead, useFindInLegendList } from "@/library/FindInPlaylist";
import type { SongRow } from "@wave/client";
import { songCount } from "@/library/TrackList";
import { useScreenSettled } from "@/lib/screenTiming";
import { online } from "@/native/waveNative";
import type { NativeYtPlaylist, NativeYtSong } from "@/native/waveYtMusic";
import { showToast } from "@/overlay/toast";
import { playDiscoverSongs } from "@/playback/actions";
import { listedTrackItem, trackItemKey, tracksTarget } from "@/playback/actionTargets";
import { useListSelection } from "@/selection/useListSelection";
import {
  mixedSongEntry,
  openMixedSongActions,
  runMixedSongSwipe,
  songSelection,
} from "@/songs/mixedSongs";
import { SongList } from "@/songs/SongList";
import { occurrenceKeys } from "@/songs/songRowState";

import { artistOpeningRequest } from "@wave/client/ytArtistFetch";
import { askYtMusic } from "./askYtMusic";
import { streamedArtistContextNow } from "./streamedArtist";
import { DownloadProgressLine } from "./DownloadGroupControls";
import { keepYtList, keptYtList } from "./knownYtPages";
import {
  useInLibraryBetweenFrames,
  useLibraryFinder,
  useLoadedInLibrary,
  useLoadedLibraryFinder,
} from "./libraryFinder";
import type { YtListHead, YtListScreen } from "./routes";
import {
  runYtDownloadAction,
  runFavoritesDownloadAction,
  runYtPlaylistDownloadAction,
  useFavoritesDownload,
  useYtAlbumDownload,
  useYtPlaylistDownload,
  type YtListDownloadAction,
} from "./YtDownloads";
import { shownYtListHead } from "./ytListHead";
import type { YtMusic, YtMusicError } from "./YtMusic";
import { PageTopGradient } from "@/pageGradient/PageGradient";

const NO_SONGS: readonly NativeYtSong[] = [];

/** What a list page is: an album (with its year when known), a playlist or a Discover mix. */
export type YtListKind =
  | {
      readonly type: "album";
      readonly year: number | null;
      /** Its artists, as YouTube Music credits the album. */
      readonly artists: readonly string[];
    }
  | { readonly type: "playlist" }
  | { readonly type: "mix" };

/** [kind] as the page says it before its count and length: "Album · 2013", "Playlist". */
const kindLine = (kind: YtListKind, strings: Catalogue): string => {
  const text = strings.library.pageKind;
  if (kind.type !== "album") return text[kind.type];
  return kind.year === null ? text.album : text.albumOf(kind.year);
};

/** A YT Music album or playlist page as its screen shows it. */
export interface YtListPage {
  readonly head: YtListHead;
  /** What the page is, said before its count and length (`kindLine`). */
  readonly kind: YtListKind;
  readonly songs: readonly NativeYtSong[];
  /**
   * The list as it shows and plays, when it isn't [songs] alone: a Discover
   * mix's Library songs among its new ones. [songs] are still what downloads.
   */
  readonly listed?: readonly Song[];
}

/**
 * A page being read: loading, then the page or why it couldn't be read. A
 * playlist shows its songs as its pages come in ([rest]: more coming, all in,
 * or why the rest didn't load); an album comes whole.
 */
export type YtListLoad =
  | { readonly status: "loading" }
  | { readonly status: "loaded"; readonly page: YtListPage; readonly rest: YtPlaylistRest }
  | { readonly status: "quiet"; readonly reason: YtQuietReason };

const LOADING: YtListLoad = { status: "loading" };

const playlistPage = (playlist: NativeYtPlaylist): YtListPage => ({
  head: { title: playlist.title, line: playlist.author ?? "", artworkUrl: playlist.artworkUrl },
  kind: { type: "playlist" },
  songs: playlist.songs,
});

/**
 * Reads the page [id] of [screen]: an album's (its songs on it, with its
 * cover) or a playlist's, whose pages [onPage] hears as they come.
 */
const readPage =
  (
    screen: YtListScreen,
    id: string,
    onPage: (page: YtListPage, done: boolean) => void,
    signal: AbortSignal,
  ) =>
  (ytMusic: YtMusic["Service"]): Effect.Effect<YtListPage, YtMusicError> =>
    screen === "yt-album"
      ? ytMusic.album(id).pipe(
          Effect.map((album) => ({
            head: {
              title: album.title,
              line: joinArtists(album.artists),
              artworkUrl: album.artworkUrl,
            },
            kind: { type: "album", year: album.year, artists: album.artists },
            songs: ytAlbumSongs(id, album),
          })),
        )
      : ytMusic
          .playlist(id, {
            onPage: (playlist, done) => onPage(playlistPage(playlist), done),
            signal,
          })
          .pipe(Effect.map(playlistPage));

/**
 * Reads a YT Music album or playlist page for the screen showing it. A
 * playlist shows from its first page on; when a later page fails, the songs
 * already shown stay and `rest` says why the others didn't come.
 */
export const useYtListPage = (screen: YtListScreen, id: string) => {
  const settled = useScreenSettled();
  const connected = online();
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const key = `${screen}/${id}/${attempt}`;
  // A page read whole this session draws its songs in the first frame and isn't asked again,
  // offline too; Try Again (a later attempt) reads it anew.
  const [kept] = useState(() => keptYtList(screen, id));
  const known = attempt === 0 ? kept : undefined;
  const [answer, setAnswer] = useState<{ readonly key: string; readonly load: YtListLoad } | null>(
    null,
  );
  useEffect(() => {
    if (!settled || !connected || known !== undefined) return;
    let current = true;
    const cancel = new AbortController();
    const show = (load: YtListLoad) => {
      keepYtList(screen, id, load);
      if (current) setAnswer({ key, load });
    };
    let shown: YtListPage | null = null;
    const onPage = (page: YtListPage, done: boolean) => {
      shown = page;
      show({ status: "loaded", page, rest: done ? "read" : "reading" });
    };
    void askYtMusic(
      (ytMusic) =>
        artistOpeningRequest(online, readPage(screen, id, onPage, cancel.signal)(ytMusic)),
      cancel.signal,
    ).then(
      (result) => {
        if (Result.isSuccess(result)) {
          // A playlist's last page has been shown already.
          if (shown === null) show({ status: "loaded", page: result.success, rest: "read" });
          return;
        }
        const reason = result.failure.reason === "offline" ? "offline" : "failed";
        show(
          shown === null
            ? { status: "quiet", reason }
            : { status: "loaded", page: shown, rest: reason },
        );
      },
      () => {
        if (current) show({ status: "quiet", reason: "failed" });
      },
    );
    return () => {
      current = false;
      cancel.abort();
    };
  }, [screen, id, key, settled, connected, known]);
  const load: YtListLoad =
    answer?.key === key
      ? answer.load
      : known !== undefined
        ? known
        : connected
          ? LOADING
          : { status: "quiet", reason: "offline" };
  return { load, retry };
};

type Song = MixedSong<NativeYtSong, SongRow>;

const totalMinutes = (songs: readonly Song[], strings: Catalogue): string | null => {
  const ms = songs.reduce(
    (total, song) =>
      total + ((song.source === "library" ? song.track.durationMs : song.song.durationMs) ?? 0),
    0,
  );
  return listDuration(ms, strings.library);
};

/** What a list's download button can show: an entry to act on, or that every song is downloaded. */
type YtListDownloadButtonAction = YtListDownloadAction | "downloaded";

/** Downloaded has a check of its own, so an icon-only button doesn't look like Download. */
const DOWNLOAD_ICONS: { readonly [A in YtListDownloadButtonAction]: typeof IconDownload } = {
  downloaded: IconCircleCheck,
  downloadAlbum: IconDownload,
  downloadPlaylist: IconDownload,
  retryFailed: IconRefresh,
  cancelAlbumDownload: IconX,
  cancelPlaylistDownload: IconX,
};

/**
 * An album's or a playlist's download button, on the line above Play and Shuffle (Core's
 * `ytAlbumDownloadButton`, `ytPlaylistDownloadButton`).
 */
export interface YtListDownloadButton {
  readonly action: YtListDownloadButtonAction;
  readonly label: string;
  /** The full name ("Download Playlist"…), heard on its icon. */
  readonly accessibilityLabel: string;
  readonly onPress: () => void;
}

/** The full name of each download button in [language]. */
const downloadName = (action: YtListDownloadButtonAction, language: AppLanguage): string => {
  const { albumActions, playlistActions, downloaded } = catalogueOf(language).downloads;
  if (action === "downloaded") return downloaded;
  return action in albumActions
    ? albumActions[action as keyof typeof albumActions]
    : playlistActions[action as keyof typeof playlistActions];
};

/**
 * A page's download button from Core's [button]: an entry runs [run];
 * Downloaded only says so (tapping it never removes a file), and waits for
 * the Library's first read ([loaded]), before which every song counts as in
 * it. Its names are in [language].
 */
const pageButton = <A extends YtListDownloadAction>(
  button: YtListDownloadButtonState<A> | null,
  loaded: boolean,
  language: AppLanguage,
  run: (action: A) => void,
  name: (action: YtListDownloadButtonAction, language: AppLanguage) => string = downloadName,
): YtListDownloadButton | null => {
  if (button === null) return null;
  const { action, label } = button;
  const named = {
    action,
    label,
    accessibilityLabel: name(action, language),
  };
  if (action === "downloaded")
    return loaded
      ? { ...named, onPress: () => void showToast(catalogueOf(language).downloads.downloaded) }
      : null;
  return { ...named, onPress: () => run(action) };
};

/** An album's or a playlist's download button, as a head action on the line above Play and Shuffle. */
export const listDownloadAction = (download: YtListDownloadButton | null): HeadAction | null =>
  download === null
    ? null
    : {
        icon: DOWNLOAD_ICONS[download.action],
        label: download.label,
        accessibilityLabel: download.accessibilityLabel,
        onPress: download.onPress,
      };

/**
 * A page's download: its progress line ("Downloading · 3 of 10", "Paused · 3 of 10"), the group
 * its Pause and Cancel act on while it shows (Core's `downloadGroupKey`), and its button.
 */
export interface YtListDownload {
  readonly progress: string | null;
  readonly group: string | null;
  readonly button: YtListDownloadButton | null;
}

/**
 * Downloading the YT Music album whose songs are [songs] (none: no album):
 * its progress line ("Downloading · 3 of 10") and its button, or null. The
 * songs it queues remember [origin], the album or mix (Settings › Downloads
 * groups them by it).
 */
export const useYtAlbumDownloadButton = (
  songs: readonly NativeYtSong[],
  origin: DownloadOrigin | null,
): YtListDownload => {
  const settled = useScreenSettled();
  const active = settled && songs.length > 0;
  const inLibrary = useLoadedInLibrary(active);
  const loaded = useLoadedLibraryFinder(active) !== null;
  const group = origin === null ? null : downloadGroupKey(origin);
  const download = useYtAlbumDownload(songs, inLibrary, group);
  const { language } = useLocalisation();
  const button = ytAlbumDownloadButton(download, language);
  return {
    progress: download.line,
    group: download.line === null ? null : group,
    button:
      songs.length === 0
        ? null
        : pageButton(button, loaded, language, (action) =>
            runYtDownloadAction(action, songs, inLibrary, origin),
          ),
  };
};

/**
 * Downloading a playlist's YT Music and unsearched entries, the playlist holding [entries]:
 * its progress line ("Downloading · 3 of 10") and its button, or null. The songs it queues
 * remember [origin], the playlist.
 */
export const useYtPlaylistDownloadButton = (
  entries: readonly PlaylistItem<NativeYtSong, { readonly path: string | null }>[],
  origin: DownloadOrigin | null,
): YtListDownload => {
  const { inLibrary, loaded } = useInLibraryBetweenFrames(entries);
  const group = origin === null ? null : downloadGroupKey(origin);
  const download = useYtPlaylistDownload(entries, inLibrary, group);
  const { language } = useLocalisation();
  const button = ytPlaylistDownloadButton(download, language);
  return {
    progress: download.line,
    group: download.line === null ? null : group,
    button: pageButton(button, loaded, language, (action) =>
      runYtPlaylistDownloadAction(action, entries, inLibrary, origin),
    ),
  };
};

/** The full name of the Favorites Download's button in [language]. */
const favoritesDownloadName = (
  action: YtListDownloadButtonAction,
  language: AppLanguage,
): string => {
  const { favoritesActions, downloaded } = catalogueOf(language).downloads;
  return action in favoritesActions
    ? favoritesActions[action as keyof typeof favoritesActions]
    : downloaded;
};

/**
 * The Favorites screen's Download (Core's `favoritesDownload`): its progress line, the
 * Favorites group its Pause and Cancel act on while it shows, and its button beside Play and
 * Shuffle, there only while some favorite has no file.
 */
export const useFavoritesDownloadButton = (
  entries: readonly FavoritesDownloadEntry<NativeYtSong>[],
): YtListDownload => {
  const { inLibrary, loaded } = useInLibraryBetweenFrames(entries);
  const download = useFavoritesDownload(entries, inLibrary);
  const { language } = useLocalisation();
  return {
    progress: download.line,
    group: download.line === null ? null : downloadGroupKey(FAVORITES_ORIGIN),
    button: pageButton(
      favoritesDownloadButton(download, language),
      loaded,
      language,
      (action) => runFavoritesDownloadAction(action, entries, inLibrary),
      favoritesDownloadName,
    ),
  };
};

/**
 * The page's head: cover, title, maker, furniture (with the download icon at
 * its end), Play / Shuffle. While the
 * page loads ([loading]) it keeps what the tapped cover knew ([head]; a
 * still cover and title line when nothing is known), with a skeleton detail
 * line and Play / Shuffle.
 */
function Head({
  head,
  loading,
  furniture,
  progress,
  onPlay,
  download,
}: {
  head: YtListHead | undefined;
  loading: boolean;
  furniture: string | null;
  /** An album's download progress ("Downloading · 3 of 10") and the group its controls act on. */
  progress: Pick<YtListDownload, "progress" | "group">;
  onPlay: ((shuffle: boolean) => void) | null;
  /** The album's download button (Core's `ytAlbumDownloadButton`). */
  download: YtListDownloadButton | null;
}) {
  const { width } = useWindowDimensions();
  const cover = width - grid.margin * 2;
  const downloadAction = loading ? null : listDownloadAction(download);
  return (
    <View style={{ gap: CELL * 2, paddingBottom: CELL }}>
      {head === undefined ? (
        <HiddenSkeletonBox width={cover} height={cover} radius={largeCoverRadius(cover)} />
      ) : (
        <Artwork uri={head.artworkUrl ?? undefined} size={cover} radius={largeCoverRadius(cover)} />
      )}
      <View style={{ gap: CELL / 2 }}>
        {head === undefined ? (
          <HiddenSkeletonLine lineHeight={34} width="70%" />
        ) : (
          <CompactTitleMark>
            <Text variant="title1" accessibilityRole="header">
              {head.title}
            </Text>
          </CompactTitleMark>
        )}
        {head !== undefined && head.line !== "" && (
          <Text variant="body" weight={500} tone="secondary">
            {head.line}
          </Text>
        )}
        {loading && <HiddenSkeletonLine lineHeight={18} width="40%" />}
        {furniture !== null && (
          <LineWithActions actions={downloadAction && <HeadActionButton action={downloadAction} />}>
            <Text variant="footnote" tone="secondary" tabular>
              {furniture}
            </Text>
          </LineWithActions>
        )}
        <DownloadProgressLine download={progress} />
      </View>
      {loading ? (
        <PlayShuffleSkeleton />
      ) : (
        onPlay !== null && (
          <PlayShuffle onPlay={() => onPlay(false)} onShuffle={() => onPlay(true)} />
        )
      )}
    </View>
  );
}

/** Skeleton rows for a page's songs while it loads: enough to fill the screen under the head. */
const PAGE_SKELETON_ROWS = 6;

interface YtSongListProps {
  /** What the tapped cover knew, shown until the page arrives. */
  known: YtListHead | undefined;
  load: YtListLoad;
  context: QueueContext;
  /** An album's songs lead with their number; a playlist's with their cover. */
  numbered: boolean;
  /**
   * An album: its head is the album page's back cover (`AlbumBackCover`, as a Library album's),
   * and a track credited exactly as the album sits on one line.
   */
  album?: boolean;
  /**
   * An album or a Discover mix downloads as a whole: Download beside Play and Shuffle, and its
   * progress. Its songs remember it, by [context]'s id and its title.
   */
  albumDownload?: "album" | "mix";
  /**
   * Find in Playlist (a playlist): its field waits above the head until the
   * list is pulled down, and narrows the songs read so far as you type; while
   * more pages come, their skeleton rows stay and "No songs match" waits for them.
   */
  findable?: boolean;
  /** Repeat the existing online page read after a failure. */
  onRetry?: () => void;
}

/**
 * A YT Music album, playlist or Discover mix: its cover, title, maker
 * and furniture, Play / Shuffle, then its songs. Songs the Library has play
 * its files; the rest stream. Offline, or when YouTube fails, a quiet empty
 * state takes the songs' place. While the page loads, still skeletons stand
 * for its detail line, Play / Shuffle and songs. A playlist's songs show page
 * by page, with skeleton rows under them while more come and a line when the
 * rest didn't load; Play, Shuffle and taps play the songs shown. Its title
 * shows beside Back once scrolled past.
 */
export function YtSongList(props: YtSongListProps) {
  return (
    <CompactTitleFrame title={shownYtListHead(props.load, props.known)?.title}>
      <YtSongListPage {...props} />
    </CompactTitleFrame>
  );
}

function YtSongListPage({
  known,
  load,
  context,
  numbered,
  album = false,
  albumDownload,
  findable = false,
  onRetry,
}: YtSongListProps) {
  const { language, strings } = useLocalisation();
  const bottomInset = useChromeInset();
  const settled = useScreenSettled();
  const find = useLibraryFinder(settled && load.status === "loaded");
  const page = load.status === "loaded" ? load.page : null;
  const origin = useMemo(
    (): DownloadOrigin | null =>
      albumDownload === undefined || page === null || context.id === null
        ? null
        : { kind: albumDownload, id: context.id, name: page.head.title },
    [albumDownload, page, context.id],
  );
  const download = useYtAlbumDownloadButton(
    albumDownload !== undefined && page !== null ? page.songs : NO_SONGS,
    origin,
  );
  const songs = useMemo(
    (): readonly Song[] => (page === null ? [] : (page.listed ?? discoverSongs(page.songs, find))),
    [page, find],
  );
  const selectable = useMemo(() => songs.map(listedTrackItem), [songs]);
  const selection = useListSelection({
    items: selectable,
    keyOf: trackItemKey,
    target: tracksTarget,
  });
  const play = useCallback(
    (startIndex: number | undefined, shuffle = false) =>
      void playDiscoverSongs(songs, startIndex, context, { shuffle }),
    [songs, context],
  );
  const list = useRef<LegendListRef>(null);
  const findInList = useFindInLegendList(list, songs, entryText, findable);
  const { shown } = findInList;
  const { scroll, listProps } = useListScroll(findable ? findInList.initialOffset : 0);
  useCompactTitleList({ list, find: findable ? findInList : null, scroll });
  // Rows key by song, a real duplicate by its occurrence: a playlist filling in keeps its keys.
  const keys = useMemo(() => occurrenceKeys(songs, discoverTrackId), [songs]);
  const keyOf = useCallback((song: Song) => keys.get(song) ?? discoverTrackId(song), [keys]);
  const places = usePositions(songs);
  // An album's artists: its back cover's artist line, and the credit a one-line track matches.
  const albumArtists = page?.kind.type === "album" ? page.kind.artists : null;
  const albumCredit = useMemo(
    () =>
      album && albumArtists !== null
        ? { credit: joinArtists(albumArtists), compilation: false }
        : undefined,
    [album, albumArtists],
  );
  const source = useCallback(
    (song: Song) =>
      mixedSongEntry(
        song,
        numbered
          ? {
              leading: { kind: "trackNumber", number: (places.get(song) ?? 0) + 1 },
              album: albumCredit,
            }
          : undefined,
      ),
    [numbered, places, albumCredit],
  );
  const rowSelection = useMemo(() => songSelection(selection, listedTrackItem), [selection]);
  const head = shownYtListHead(load, known);
  const loading = load.status === "loading";
  // More of a playlist's pages on their way.
  const reading = load.status === "loaded" && load.rest === "reading";
  const restLine = load.status === "loaded" ? ytPlaylistRestLine(load.rest, language) : null;
  const furniture =
    page === null
      ? null
      : [
          // An album's back cover says its year alone, as a Library album's does.
          album && page.kind.type === "album" ? page.kind.year : kindLine(page.kind, strings),
          songCount(songs.length, strings),
          totalMinutes(songs, strings),
        ]
          .filter((part) => part !== null)
          .join(" · ");

  const pageHead = (
    <>
      {album && (head !== undefined || loading) && (
        <AlbumBackCover
          title={head?.title}
          artworkUri={head?.artworkUrl ?? undefined}
          artist={
            head === undefined
              ? null
              : {
                  name: head.line,
                  accessibilityLabel: strings.library.goTo(head.line),
                  onPress:
                    albumArtists === null || albumArtists.length === 0
                      ? null
                      : () => {
                          const link = streamedArtistLink(albumArtists, streamedArtistContextNow());
                          if (link !== undefined) followStreamedArtistLink(link);
                        },
                }
          }
          furniture={furniture}
          loading={loading}
          download={loading ? null : listDownloadAction(download.button)}
          progress={download}
          onPlay={songs.length === 0 ? null : (shuffle) => play(undefined, shuffle)}
        />
      )}
      {!album && (head !== undefined || loading) && (
        <Head
          head={head}
          loading={loading}
          furniture={furniture}
          progress={download}
          onPlay={songs.length === 0 ? null : (shuffle) => play(undefined, shuffle)}
          download={download.button}
        />
      )}
      {load.status === "quiet" && (
        <>
          <EmptyState
            icon={load.reason === "offline" ? IconWifiOff : IconCloudOff}
            title={load.reason === "offline" ? strings.library.offline : strings.library.noAnswer}
            message={
              load.reason === "offline"
                ? strings.library.songsNeedNetwork
                : strings.library.songsCouldntLoad
            }
          />
          {onRetry !== undefined && (
            <TextButton label={strings.library.tryAgain} onPress={onRetry} />
          )}
        </>
      )}
    </>
  );

  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader />
      <FindFrame find={findInList} of="playlist">
        <SongList
          {...listProps}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ref={list}
          className="flex-1"
          data={shown}
          keyExtractor={keyOf}
          song={source}
          context={context}
          selection={rowSelection}
          // A found song plays the whole playlist from its own place in it.
          onPlay={(song) => play(places.get(song))}
          onMenu={openMixedSongActions}
          onSongSwipe={(song, shown) => runMixedSongSwipe(song, shown)}
          contentContainerStyle={{
            paddingHorizontal: grid.margin,
            paddingBottom: bottomInset,
            minHeight: findable ? findInList.minHeight : undefined,
          }}
          initialScrollOffset={findable ? findInList.initialScrollOffset : undefined}
          ListHeaderComponent={
            <CompactTitleHead>
              {findable ? (
                // Pages still on their way may hold matches: no "No songs match" until they're all in.
                <FindHead find={findInList} header={pageHead} allRead={!reading} of="playlist" />
              ) : (
                pageHead
              )}
            </CompactTitleHead>
          }
          ListFooterComponent={
            loading ? (
              <TrackSkeletons
                count={PAGE_SKELETON_ROWS}
                leading={numbered ? "number" : "artwork"}
              />
            ) : reading ? (
              // More pages coming: skeleton rows at the list's end, where their songs will go.
              <TrackSkeletons leading={numbered ? "number" : "artwork"} />
            ) : (
              <RestLine line={restLine} />
            )
          }
        />
      </FindFrame>
    </View>
  );
}

/** Under a playlist's songs when the rest couldn't be read. */
function RestLine({ line }: { line: string | null }) {
  if (line === null) return null;
  return (
    <View className="justify-center" style={{ minHeight: CELL * 6, paddingTop: CELL * 2 }}>
      <Text variant="footnote" tone="secondary">
        {line}
      </Text>
    </View>
  );
}
