import { ArtistShows } from "@/library/ArtistShows";
import { useFavoriteWithoutFileVideos } from "@/library/favorites";
import { useFollowAction } from "@/library/FollowButton";
import { InLibraryPill, useInLibraryVisit } from "@/library/InLibraryPill";
import { useScreenContent } from "@/lib/screenTiming";
import {
  ARTIST_PAGE_SONGS,
  fullRadius,
  artistPageItems,
  discoverTrackId,
  inLibraryFilter,
  type ArtistPageItem,
  type Catalogue,
  type DiscoverSong,
  type SimilarArtistLink,
  type YtArtistAbout,
  type YtArtistPageNote,
  type YtArtistRelease,
  type YtArtistShelf,
} from "@wave/core";
import { Image } from "expo-image";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useMemo, type ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import { Text } from "@/components/Text";

import { ArtistMonogram } from "@/catalog/ArtistImage";
import { CatalogLine } from "@/catalog/CatalogLine";
import { TitleHead, titleHeadHeight } from "@/catalog/TitleHead";
import { COVER_ROW_TILE, CoverRow } from "@/catalog/CoverRow";
import { CELL, grid } from "@/catalog/grid";
import { PlayShuffle, ListAction } from "@/catalog/PlayShuffle";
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
  useCompactTitleTopList,
} from "@/components/CompactTitle";
import { ScreenHeader } from "@/components/ScreenHeader";
import { TextButton } from "@/components/TextButton";
import { albumCardRowHeight, toAlbumSummary } from "@/library/AlbumGrid";
import { artistSlotSize } from "@/library/artistSlotSize";
import { ArtistAbout } from "@/library/ArtistAbout";
import { LibraryAlbumCard } from "@/library/LibraryAlbumCard";
import { SEE_MORE_ROW, SeeMoreRow } from "@/library/SeeMoreRow";
import { SimilarArtistsRow, similarArtistsRowHeight } from "@/library/SimilarArtistsRow";
import type { AlbumRow, ArtistRow, SongRow } from "@wave/client";
import { openAlbum } from "@/library/routes";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { openAlbumActions } from "@/playback/ActionsMenu";
import { playPage } from "@/playback/actions";
import {
  artistSelectionItems,
  artistSelectionTarget,
  mixedItemKey,
  type MixedItem,
} from "@/playback/mixedItems";
import { albumSelectionOf, ytAlbumSelectionOf } from "@/selection/mixedSelection";
import { selectableRow } from "@/selection/selectableRow";
import { useListSelection, type ListSelection } from "@/selection/useListSelection";
import { listedTrackItem } from "@/playback/actionTargets";
import { useThemeColor } from "@/theme/useThemeColor";
import { useYtArtistPage } from "@/ytmusic/artistPage";
import { mixedSongEntry, mixedPageSongHandlers, songSelection } from "@/songs/mixedSongs";
import { SongList } from "@/songs/SongList";
import { occurrenceKeys } from "@/songs/songRowState";
import { ytArtistNote, YtReleaseCard } from "@/ytmusic/YtArtistSection";
import { useLocalisation } from "@/localisation/localisation";
import { openYtArtistSongs, useOpenedArtistCover, YT_ARTIST_BY_NAME } from "@/ytmusic/routes";
import { PageTopGradient } from "@/pageGradient/PageGradient";

type Song = DiscoverSong<NativeYtSong, SongRow>;
type Release = YtArtistRelease<AlbumRow>;

/** A cover on a shelf: the release. */
interface Cover {
  readonly release: Release;
}

type Similar = SimilarArtistLink<ArtistRow>;

type Item = ArtistPageItem<Cover, Song, Similar, YtArtistAbout>;

/**
 * What the screen is: the artist's page, or their Songs screen, which its See
 * more opens (docs/spec.md › Artist songs).
 */
type ArtistView = "page" | "songs";

/** How the screen was opened: its route's id (a browse id or `by-name`), the name, offline. */
interface Opened {
  readonly id: string;
  readonly name: string | null;
  readonly offline: boolean;
}

const NO_SONGS: readonly Song[] = [];

/** The quiet line in place of what the page can't show (while it loads, skeletons show). */
const pageNote = (note: Exclude<YtArtistPageNote, "loading">, strings: Catalogue): string =>
  note === "off" ? strings.library.ytArtistOff : ytArtistNote(note, strings);

/**
 * As the integrated Library artist page lays it out: the releases, then the
 * first songs under their count and See more, then Fans might also like and
 * About.
 */
const pageItems = (
  shelves: readonly YtArtistShelf<AlbumRow>[],
  songs: readonly Song[],
  similar: readonly Similar[],
  about: YtArtistAbout | null,
  { library }: Catalogue,
): Item[] =>
  artistPageItems(
    shelves.map((shelf) => ({
      label: shelf.kind === "albums" ? library.albums : library.singlesAndEps,
      covers: shelf.releases.map((release): Cover => ({ release })),
    })),
    songs,
    library.countedHeading(library.songs, songs.length),
    null,
    {
      similar: { label: library.fansAlsoLike, artists: similar },
      ...(about === null ? {} : { about }),
    },
    ARTIST_PAGE_SONGS,
  );

/** The Songs screen's list: every song of the artist. */
const songItems = (songs: readonly Song[]): Item[] =>
  songs.map((song, index): Item => ({ type: "song", song, index }));

const itemType = (item: Item): Item["type"] => item.type;

/**
 * A shelf as one row of covers that scrolls sideways: a release the Library
 * has is its album, opened integrated as the page always is; the others are
 * YouTube Music's.
 */
function ReleaseRow({
  covers,
  selection,
  height,
}: {
  covers: readonly Cover[];
  selection: ListSelection<MixedItem>;
  height: number;
}) {
  const albums = useMemo(() => albumSelectionOf(selection), [selection]);
  const releases = useMemo(() => ytAlbumSelectionOf(selection), [selection]);
  return (
    <View style={{ height }}>
      <CoverRow staged>
        {covers.map(({ release: { album, library } }) =>
          library === null ? (
            <YtReleaseCard
              key={album.browseId}
              album={album}
              size={COVER_ROW_TILE}
              selection={releases}
            />
          ) : (
            <LibraryAlbumCard
              key={`album-${library.id}`}
              albumId={library.id}
              title={library.title}
              artist={library.albumArtist}
              artworkUri={toAlbumSummary(library).artworkUri}
              size={COVER_ROW_TILE}
              {...selectableRow(
                library,
                albums,
                () => openAlbum(library.id, library, { integrated: true }),
                (options) => openAlbumActions(library, options),
              )}
            />
          ),
        )}
      </CoverRow>
    </View>
  );
}

/** The artist's image from YouTube Music as a large circle, else their initial. */
function YtArtistImage({
  name,
  uri,
  held,
  size,
}: {
  name: string;
  uri: string | null;
  /** The cover drawn before [uri], held until it decodes so the head never blanks. */
  held: string | null;
  size: number;
}) {
  const fill = useThemeColor("fill");
  const circle = { width: size, height: size, borderRadius: fullRadius(size) };
  if (uri !== null)
    return (
      <Image
        source={{ uri }}
        placeholder={held === null || held === uri ? undefined : { uri: held }}
        placeholderContentFit="cover"
        style={[circle, { backgroundColor: fill }]}
        contentFit="cover"
        accessibilityIgnoresInvertColors
      />
    );
  return <ArtistMonogram name={name} size={size} />;
}

/**
 * The page's head: image, name, Follow under it, then Play and Shuffle and
 * [filter] (In Library) on its own line under them. While the page loads
 * ([loading]) a still circle stands in for an image not known yet, a line for
 * a name not known yet, and Play and Shuffle have their skeleton.
 */
function Head({
  browseId,
  name,
  artworkUrl,
  cover,
  loading,
  onPlay,
  filter,
}: {
  browseId: string | null;
  name: string | null;
  artworkUrl: string | null;
  cover: string | null;
  loading: boolean;
  onPlay: ((shuffle: boolean) => void) | null;
  filter: ReactNode;
}) {
  const follow = useFollowAction({ name: name ?? "", ytBrowseId: browseId });
  const { width } = useWindowDimensions();
  // Three fifths of the content width, on the cell grid.
  const size = Math.floor(((width - grid.margin * 2) * 0.6) / CELL) * CELL;
  return (
    <View style={{ gap: CELL * 2, paddingBottom: CELL * 2 }}>
      <View className="items-center" style={{ gap: CELL * 2 }}>
        {loading && artworkUrl === null ? (
          <HiddenSkeletonBox width={size} height={size} radius={fullRadius(size)} />
        ) : (
          <YtArtistImage name={name ?? ""} uri={artworkUrl} held={cover} size={size} />
        )}
        {name === null ? (
          // A title line (global.css's title1), its bar centred under the circle.
          <View style={{ width: size * 0.8 }}>
            <HiddenSkeletonLine lineHeight={34} width="100%" />
          </View>
        ) : (
          <CompactTitleMark>
            <Text
              variant="title1"
              className="text-center"
              accessibilityRole="header"
              numberOfLines={2}
            >
              {name}
            </Text>
          </CompactTitleMark>
        )}
      </View>
      {name !== null && (
        // No count line to end here, so Follow keeps its label, under the name.
        <View className="items-center">
          <ListAction {...follow} />
        </View>
      )}
      {loading ? (
        <PlayShuffleSkeleton />
      ) : onPlay !== null ? (
        <PlayShuffle onPlay={() => onPlay(false)} onShuffle={() => onPlay(true)} />
      ) : null}
      {filter}
    </View>
  );
}

/**
 * The Songs screen's head: the artist's name, "Songs · 42" under it, then Play
 * and Shuffle and [filter] (In Library) under them.
 */
function SongsHead({
  name,
  count,
  loading,
  onPlay,
  filter,
}: {
  name: string | null;
  count: number;
  loading: boolean;
  onPlay: ((shuffle: boolean) => void) | null;
  filter: ReactNode;
}) {
  const { strings } = useLocalisation();
  return (
    <View style={{ gap: CELL, paddingTop: CELL, paddingBottom: CELL * 2 }}>
      {name === null ? (
        <HiddenSkeletonLine lineHeight={34} width="60%" />
      ) : (
        <CompactTitleMark>
          <Text variant="title1" accessibilityRole="header" numberOfLines={2}>
            {name}
          </Text>
        </CompactTitleMark>
      )}
      {!loading && (
        <CatalogLine>{strings.library.countedHeading(strings.library.songs, count)}</CatalogLine>
      )}
      {loading ? (
        <PlayShuffleSkeleton />
      ) : onPlay !== null ? (
        <PlayShuffle onPlay={() => onPlay(false)} onShuffle={() => onPlay(true)} />
      ) : null}
      {filter}
    </View>
  );
}

/** A quiet line (offline, YT Music off…) and Try Again when it can be asked again. */
function QuietLine({
  note,
  retry,
  onRetry,
}: {
  note: string | null;
  retry: boolean;
  onRetry: () => void;
}) {
  const { strings } = useLocalisation();
  if (note === null && !retry) return null;
  return (
    <View style={{ paddingTop: CELL * 2 }}>
      {note !== null && (
        <View className="justify-center" style={{ minHeight: CELL * 6 }}>
          <Text variant="footnote" tone="secondary">
            {note}
          </Text>
        </View>
      )}
      {retry && <TextButton label={strings.library.tryAgain} onPress={onRetry} />}
    </View>
  );
}

/** The page's list, inside the screen's `CompactTitleFrame`. */
function YtArtistList({
  page: { view, similar, retry, browseId, name, contextId },
  cover,
  shows,
  opened,
  filter,
}: {
  page: ReturnType<typeof useYtArtistPage>;
  cover: string | null;
  shows: ArtistView;
  opened: Opened;
  /** The In Library pill, or null where it isn't offered. */
  filter: ReactNode;
}) {
  const songsView = shows === "songs";
  const { strings } = useLocalisation();
  const bottomInset = useChromeInset();
  const { list, listProps } = useCompactTitleTopList();
  const { fontScale } = useWindowDimensions();
  const similarRow = similarArtistsRowHeight(fontScale);
  const shelfRow = albumCardRowHeight(COVER_ROW_TILE, fontScale);
  const songs = view?.songs ?? NO_SONGS;
  // The page checks the releases and the songs it shows; the Songs screen every song.
  const selectable = useMemo(
    () =>
      view === null
        ? []
        : songsView
          ? artistSelectionItems([], view.songs)
          : artistSelectionItems(view.shelves, view.songs.slice(0, ARTIST_PAGE_SONGS)),
    [view, songsView],
  );
  const selection = useListSelection({
    items: selectable,
    keyOf: mixedItemKey,
    target: artistSelectionTarget,
  });
  const rowSelection = useMemo(
    () =>
      songSelection(selection, (item: Item): MixedItem | null =>
        item.type === "song" ? { kind: "track", item: listedTrackItem(item.song) } : null,
      ),
    [selection],
  );
  const items = useMemo(
    () =>
      view === null
        ? []
        : songsView
          ? songItems(view.songs)
          : pageItems(view.shelves, view.songs, similar, view.about, strings),
    [view, songsView, similar, strings],
  );
  // Songs key by id, a real duplicate by its occurrence, never by place.
  const songKeys = useMemo(() => occurrenceKeys(songs, discoverTrackId), [songs]);
  const itemKey = useCallback(
    (item: Item): string =>
      item.type === "section"
        ? `section-${item.label}`
        : item.type === "shelf"
          ? `shelf-${item.label}`
          : item.type === "similar"
            ? "similar"
            : item.type === "about"
              ? "about"
              : item.type === "more"
                ? "more"
                : (songKeys.get(item.song) ?? discoverTrackId(item.song)),
    [songKeys],
  );
  const context = useMemo(() => ({ kind: "ytArtist", id: contextId }) as const, [contextId]);
  const play = useCallback(
    (startIndex: number | undefined, shuffle = false) =>
      void playPage(songs, startIndex, context, { shuffle }),
    [songs, context],
  );
  // Until the artist's page is in, skeletons hold its place (the view waits on the Library first).
  const loading = view === null || view.note === "loading";
  // The page's own image once it's read, else the cover the tapped tile drew.
  const artworkUrl = view?.artworkUrl ?? cover;
  const header = useMemo(
    () =>
      name === null && !loading ? null : songsView ? (
        <SongsHead
          name={name}
          count={songs.length}
          loading={loading}
          onPlay={songs.length === 0 ? null : (shuffle) => play(undefined, shuffle)}
          filter={filter}
        />
      ) : (
        <Head
          name={name}
          browseId={browseId}
          artworkUrl={artworkUrl}
          cover={cover}
          loading={loading}
          onPlay={songs.length === 0 ? null : (shuffle) => play(undefined, shuffle)}
          filter={filter}
        />
      ),
    [name, browseId, artworkUrl, cover, loading, songs.length, play, songsView, filter],
  );
  const footer = useMemo(
    () =>
      loading ? (
        <TrackSkeletons />
      ) : view === null ? null : (
        <QuietLine
          note={view.note === null ? null : pageNote(view.note, strings)}
          retry={view.retry}
          onRetry={retry}
        />
      ),
    [loading, view, retry, strings],
  );
  const contentStyle = useMemo(
    () => ({ paddingHorizontal: grid.margin, paddingBottom: bottomInset }),
    [bottomInset],
  );

  const renderSlot = useCallback(
    ({ item }: { item: Item }) => {
      if (item.type === "section") return <TitleHead label={item.label} />;
      // Keyed by shelf, so a recycled row doesn't keep another shelf's scroll position.
      if (item.type === "shelf")
        return (
          <ReleaseRow
            key={item.label}
            covers={item.covers}
            selection={selection}
            height={shelfRow}
          />
        );
      if (item.type === "similar")
        return (
          <SimilarArtistsRow
            artists={item.artists}
            height={similarRow}
            selecting={selection.selecting}
          />
        );
      if (item.type === "about") return <ArtistAbout about={item.about} />;
      if (item.type === "more")
        return (
          <SeeMoreRow
            onPress={() => openYtArtistSongs(opened.id, name ?? opened.name, opened.offline)}
          />
        );
      return null;
    },
    [selection, similarRow, shelfRow, opened, name],
  );
  const slotSize = useCallback(
    (item: Item): number | undefined =>
      artistSlotSize(item.type, titleHeadHeight(fontScale), similarRow, SEE_MORE_ROW, shelfRow),
    [similarRow, shelfRow, fontScale],
  );

  return (
    <SongList
      {...listProps}
      ref={list}
      className="flex-1"
      data={items}
      keyExtractor={itemKey}
      song={(item) => (item.type === "song" ? mixedSongEntry(item.song) : null)}
      context={context}
      renderSlot={renderSlot}
      slotType={itemType}
      slotSize={slotSize}
      extraData={{ selection: selection.selection, opened, name }}
      selection={rowSelection}
      onPlay={(item) => {
        if (item.type === "song") play(item.index);
      }}
      {...mixedPageSongHandlers}
      contentContainerStyle={contentStyle}
      ListHeaderComponent={
        <CompactTitleHead>
          {header}
          {!songsView && <ArtistShows name={name ?? ""} />}
        </CompactTitleHead>
      }
      ListFooterComponent={footer}
    />
  );
}

/**
 * A YouTube Music artist the Library doesn't have, opened by their browse id
 * (`/library/yt-artist/<UC…>?name=<name>`) or, from a streamed song, by their
 * name (`/library/yt-artist/by-name?name=<name>`, found with an Artists
 * search; "Not found online." when nobody matches): their image and
 * name, Play and Shuffle, their Albums and Singles & EPs (a release the Library has opens
 * the Library album), every song of theirs, their songs playlist read
 * whole (the Library's play its files, the rest stream), Fans might also
 * like, the similar artists YouTube Music lists for them (one the Library has
 * opens the Library's page), and About, their description and counts. It's
 * read as it opens and saved for a week; offline or failing, a quiet line with
 * Try Again, under the similar artists and the About of a page seen before; with YT Music off, it says so.
 */
export default function YtArtistScreen() {
  return <YtArtistScreenOf shows="page" />;
}

/**
 * The YouTube Music artist's Songs screen, which their page's See more opens
 * (`/library/yt-artist/<id>/songs`, `openYtArtistSongs`): the artist's name
 * over "Songs · 42", Play and Shuffle, and every song of theirs, read as the
 * page reads them.
 */
export function YtArtistSongsScreen() {
  return <YtArtistScreenOf shows="songs" />;
}

function YtArtistScreenOf({ shows }: { shows: ArtistView }) {
  useScreenContent(true);
  const params = useLocalSearchParams<{ id: string; name?: string; offline?: string }>();
  const browseId = params.id === YT_ARTIST_BY_NAME ? null : (params.id ?? "");
  const knownName = params.name === undefined || params.name === "" ? null : params.name;
  const offline = params.offline === "1";
  const read = useYtArtistPage(browseId, knownName, offline);
  // In Library, for this visit of the page and its Songs screen: offered once the page's songs
  // mix the Library's with streams, it narrows every row, count and play.
  const favoriteVideos = useFavoriteWithoutFileVideos();
  const [libraryOnly, toggleLibraryOnly] = useInLibraryVisit(`yt:${read.contextId}`);
  const inLibrary = useMemo(
    () => inLibraryFilter(read.view?.songs ?? NO_SONGS, favoriteVideos, libraryOnly),
    [read.view, favoriteVideos, libraryOnly],
  );
  const page = useMemo(
    () =>
      read.view === null || inLibrary.rows === read.view.songs
        ? read
        : { ...read, view: { ...read.view, songs: inLibrary.rows } },
    [read, inLibrary.rows],
  );
  const loading = read.view === null || read.view.note === "loading";
  const filter =
    inLibrary.offered && !loading ? (
      <InLibraryPill on={libraryOnly} onToggle={toggleLibraryOnly} />
    ) : null;
  const cover = useOpenedArtistCover(browseId);
  const id = params.id ?? "";
  const opened = useMemo(() => ({ id, name: knownName, offline }), [id, knownName, offline]);
  return (
    <CompactTitleFrame title={page.name ?? undefined}>
      <View className="flex-1 bg-background">
        <PageTopGradient />
        <ScreenHeader />
        <YtArtistList page={page} cover={cover} shows={shows} opened={opened} filter={filter} />
      </View>
    </CompactTitleFrame>
  );
}
