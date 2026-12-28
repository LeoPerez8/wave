import { largeCoverRadius } from "@wave/core";
import IconCircleCheck from "@tabler/icons-react-native/IconCircleCheck";
import IconDownload from "@tabler/icons-react-native/IconDownload";
import IconRefresh from "@tabler/icons-react-native/IconRefresh";
import IconX from "@tabler/icons-react-native/IconX";
import {
  catalogueOf,
  discoverTrackId,
  joinArtists,
  ytAlbumDownloadButton,
  ytAlbumSongs,
  ytPlaylistDownloadButton,
  type AppLanguage,
  type Catalogue,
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
import { useCallback, useEffect, useMemo, useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";

import { usePositions } from "@/lib/usePositions";
import { Artwork } from "@/catalog/Artwork";
import { ArtistImage } from "@/catalog/ArtistImage";
import { CELL, grid } from "@/catalog/grid";
import {
  HeadActionButton,
  LineWithActions,
  PlayShuffle,
  type HeadAction,
} from "@/catalog/PlayShuffle";
import { useChromeInset } from "@/chrome/chrome";
import {
  CompactTitleFrame,
  CompactTitleHead,
  CompactTitleMark,
  useCompactTitleTopList,
} from "@/components/CompactTitle";
import { ScreenHeader } from "@/components/ScreenHeader";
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
  type ListedSong,
} from "@/songs/mixedSongs";
import { SongList } from "@/songs/SongList";
import { occurrenceKeys } from "@/songs/songRowState";

import { artistOpeningRequest } from "@wave/client/ytArtistFetch";
import { askYtMusic } from "./askYtMusic";
import { useBeenOnline } from "./beenOnline";
import { DownloadProgressLine } from "./DownloadGroupControls";
import { keepYtList, keptYtList } from "./knownYtPages";
import {
  useInLibraryBetweenFrames,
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
import type { YtMusic, YtMusicError } from "./YtMusic";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { HeldScrollView } from "@/motion/HeldScrollLock";

/** What a list page is: an album (with its year when known) or a playlist. */
export type YtListKind =
  | {
      readonly type: "album";
      readonly year: number | null;
      /** Its artists, as YouTube Music credits the album. */
      readonly artists: readonly string[];
      /** What the page says of each song, in order: its number and disc (Core's `ytAlbumPageSongs`). */
      readonly tracks: readonly {
        readonly trackNumber: number | null;
        readonly discNumber?: number | null;
      }[];
    }
  | { readonly type: "playlist" };

/** A YT Music album or playlist page as its screen shows it. */
export interface YtListPage {
  readonly head: YtListHead;
  readonly kind: YtListKind;
  readonly songs: readonly NativeYtSong[];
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
            kind: {
              type: "album",
              year: album.year,
              artists: album.artists,
              tracks: album.tracks.map(({ trackNumber, discNumber }) => ({
                trackNumber,
                discNumber,
              })),
            },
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
  const connected = useBeenOnline();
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

/** How long [songs] play together, as a head says it; null when it's unknown. */
export const totalMinutes = (songs: readonly ListedSong[], strings: Catalogue): string | null => {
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
 * The Favorites screen's Download (Core's `favoritesDownloadView`): its progress line, the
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
 * A Discover mix's page: its cover, title, maker and furniture (with the download icon at its
 * end), Play / Shuffle, then its songs. Songs the Library has play its files; the rest stream.
 * Its title shows beside Back once scrolled past. A playlist opens on the Playlist page
 * (`PlaylistPage`), an album on the Album page (`AlbumPage`).
 */
export function YtSongList(props: YtMix) {
  return (
    <CompactTitleFrame title={props.head.title}>
      <YtSongListPage {...props} />
    </CompactTitleFrame>
  );
}

interface YtMix {
  readonly id: string;
  readonly head: YtListHead;
  /** Its new songs, which its download saves; they remember it by [id] and title. */
  readonly songs: readonly NativeYtSong[];
  /** The mix as it shows and plays: its Library songs among the new ones. */
  readonly listed: readonly ListedSong[];
  /** The credited artists represented by a Discover mix. */
  readonly artists?: readonly string[];
  /** Discover mix pages use the Home shortcut's compact cover. */
  readonly compactMix?: boolean;
}

function YtSongListPage({ id, head, songs, listed, artists, compactMix = false }: YtMix) {
  const { strings } = useLocalisation();
  const [namesOnly, setNamesOnly] = useState(false);
  const { width } = useWindowDimensions();
  const cover = width - grid.margin * 2;
  const bottomInset = useChromeInset();
  const context = useMemo((): QueueContext => ({ kind: "discoverMix", id }), [id]);
  const origin = useMemo(
    (): DownloadOrigin => ({ kind: "mix", id, name: head.title }),
    [id, head.title],
  );
  const download = useYtAlbumDownloadButton(songs, origin);
  const downloadAction = listDownloadAction(download.button);
  const selectable = useMemo(() => listed.map(listedTrackItem), [listed]);
  const selection = useListSelection({
    items: selectable,
    keyOf: trackItemKey,
    target: tracksTarget,
  });
  const rowSelection = useMemo(() => songSelection(selection, listedTrackItem), [selection]);
  const { list, listProps } = useCompactTitleTopList();
  const keys = useMemo(() => occurrenceKeys(listed, discoverTrackId), [listed]);
  const keyOf = useCallback((song: ListedSong) => keys.get(song) ?? discoverTrackId(song), [keys]);
  const places = usePositions(listed);
  const play = (startIndex: number | undefined, shuffle = false) =>
    void playDiscoverSongs(listed, startIndex, context, { shuffle });
  const furniture = [
    strings.library.pageKind.mix,
    songCount(listed.length, strings),
    totalMinutes(listed, strings),
  ]
    .filter((part) => part !== null)
    .join(" · ");
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader />
      <SongList
        {...listProps}
        ref={list}
        className="flex-1"
        data={listed}
        keyExtractor={keyOf}
        song={mixedSongEntry}
        context={context}
        selection={rowSelection}
        onPlay={(song) => play(places.get(song))}
        onMenu={openMixedSongActions}
        onSongSwipe={(song, shown) => runMixedSongSwipe(song, shown)}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
        ListHeaderComponent={
          <CompactTitleHead>
            <View style={{ gap: CELL * 2, paddingBottom: CELL }}>
              {compactMix ? (
                <View className="items-center" style={{ gap: CELL }}>
                  <Artwork
                    uri={head.artworkUrl ?? undefined}
                    size={CELL * 14}
                    radius={largeCoverRadius(CELL * 14)}
                  />
                  <CompactTitleMark>
                    <Text
                      variant="title2"
                      accessibilityRole="header"
                      style={{ textAlign: "center" }}
                    >
                      {head.title}
                    </Text>
                  </CompactTitleMark>
                </View>
              ) : (
                <Artwork
                  uri={head.artworkUrl ?? undefined}
                  size={cover}
                  radius={largeCoverRadius(cover)}
                />
              )}
              {!compactMix && (
                <View style={{ gap: CELL / 2 }}>
                  <CompactTitleMark>
                    <Text variant="title1" accessibilityRole="header">
                      {head.title}
                    </Text>
                  </CompactTitleMark>
                  {head.line !== "" && (
                    <Text variant="body" weight={500} tone="secondary">
                      {head.line}
                    </Text>
                  )}
                  <LineWithActions
                    actions={downloadAction && <HeadActionButton action={downloadAction} />}
                  >
                    <Text variant="footnote" tone="secondary" tabular>
                      {furniture}
                    </Text>
                  </LineWithActions>
                  <DownloadProgressLine download={download} />
                </View>
              )}
              {compactMix && (
                <View style={{ gap: CELL / 2 }}>
                  {head.line !== "" && (
                    <Text variant="body" weight={500} tone="secondary">
                      {head.line}
                    </Text>
                  )}
                  {artists !== undefined && artists.length > 0 && (
                    <>
                      {namesOnly ? (
                        <Text variant="footnote" tone="secondary">
                          {artists.join(", ")}
                        </Text>
                      ) : (
                        <HeldScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={{ gap: CELL, paddingTop: CELL / 2 }}
                          accessibilityLabel={strings.discover.participatingArtists}
                        >
                          {artists.map((name) => (
                            <View
                              key={name}
                              style={{ alignItems: "center", gap: CELL / 2, width: 76 }}
                            >
                              <ArtistImage
                                artist={{ name, thumbPath: null, artworkPath: null }}
                                size={CELL * 5}
                              />
                              <Text
                                variant="caption"
                                numberOfLines={2}
                                style={{ textAlign: "center" }}
                              >
                                {name}
                              </Text>
                            </View>
                          ))}
                        </HeldScrollView>
                      )}
                    </>
                  )}
                  <LineWithActions
                    actions={
                      (artists !== undefined && artists.length > 0) || downloadAction ? (
                        <View className="flex-row items-center" style={{ gap: CELL }}>
                          {artists !== undefined && artists.length > 0 && (
                            <TextButton
                              label={
                                namesOnly
                                  ? strings.discover.artistsShow
                                  : strings.discover.artistsNamesOnly
                              }
                              accessibilityState={{ expanded: !namesOnly }}
                              onPress={() => setNamesOnly((only) => !only)}
                              labelVariant={{ variant: "footnote" }}
                            />
                          )}
                          {downloadAction && <HeadActionButton action={downloadAction} />}
                        </View>
                      ) : undefined
                    }
                  >
                    <Text variant="footnote" tone="secondary" tabular>
                      {furniture}
                    </Text>
                  </LineWithActions>
                  <DownloadProgressLine download={download} />
                </View>
              )}
              {listed.length > 0 && (
                <PlayShuffle
                  onPlay={() => play(undefined)}
                  onShuffle={() => play(undefined, true)}
                />
              )}
            </View>
          </CompactTitleHead>
        }
      />
    </View>
  );
}
