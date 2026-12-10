import { ArtistShows } from "@/library/ArtistShows";
import { useFollowAction } from "@/library/FollowButton";
import { useScreenContent } from "@/lib/screenTiming";

import {
  ARTIST_PAGE_SONGS,
  artistPageItems,
  inLibraryFilter,
  artistSongOrder,
  sortSongs,
  ytTrackId,
  type ArtistPageItem,
  type Catalogue,
  type RankedArtistSong,
  type SongSort,
  type SimilarArtistLink,
  type YtArtistAbout,
  type YtArtistAlbum,
} from "@wave/core";
import type { LegendListRef } from "@legendapp/list/react-native";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";

import { ArtistImage } from "@/catalog/ArtistImage";
import { TitleHead, titleHeadHeight } from "@/catalog/TitleHead";
import { COVER_ROW_TILE, CoverRow } from "@/catalog/CoverRow";
import { CELL, grid } from "@/catalog/grid";
import {
  AlbumCardSkeleton,
  SKELETON_TILES,
  SkeletonGroup,
  TrackSkeletons,
} from "@/catalog/Skeletons";

import { useChromeInset } from "@/chrome/chrome";
import { CompactTitleHead, CompactTitleMark, useCompactTitleList } from "@/components/CompactTitle";
import { useListScroll } from "@/lib/useListScroll";
import { playPage } from "@/playback/actions";

import { openAlbumActions } from "@/playback/ActionsMenu";
import { mixedTarget, type MixedItem } from "@/playback/actionTargets";
import {
  albumItem,
  ytAlbumItem,
  trackItem,
  ytTrackItem,
  mixedItemKey,
} from "@/playback/mixedItems";
import { albumSelectionOf, ytAlbumSelectionOf } from "@/selection/mixedSelection";
import { toAlbumSummary } from "@/library/AlbumGrid";
import { artistSlotSize } from "@/library/artistSlotSize";
import { ArtistAbout } from "@/library/ArtistAbout";
import { DetailFrame } from "@/library/DetailFrame";
import {
  entryText,
  FindField,
  FindFrame,
  FindHead,
  useFindInLegendList,
} from "@/library/FindInPlaylist";
import { useInLibrary } from "@/library/InLibraryPill";
import { useArtistAwards } from "@/library/artistAwards";
import {
  ARTIST_TAB_BAR,
  ArtistAwards,
  ArtistHero,
  ArtistTabBar,
  gridTile,
  ReleaseGridRow,
  ReleaseKindPills,
  SongsHeadRow,
  type ArtistTab,
} from "@/library/ArtistTabs";
import { useFavoriteWithoutFileVideos } from "@/library/favorites";

import { useArtist } from "@/library/hooks";
import { LibraryAlbumCard } from "@/library/LibraryAlbumCard";
import type { AlbumRow, ArtistDetail, ArtistRow, SongRow } from "@wave/client";
import {
  openAlbum,
  openArtistSongs,
  parseId,
  useKnownRow,
  useOpenedIntegrated,
} from "@/library/routes";
import { SEE_MORE_ROW, SeeMoreRow } from "@/library/SeeMoreRow";
import { SimilarArtistsRow, similarArtistsRowHeight } from "@/library/SimilarArtistsRow";
import { SongSortButton } from "@/library/SongSortButton";
import { useSongSort } from "@/library/songSort";
import { ListIntro, songCount } from "@/library/TrackList";
import { useLocalisation } from "@/localisation/localisation";
import { SongList } from "@/songs/SongList";
import type { SongListEntry } from "@/songs/songListSources";
import { mixedSongEntry, mixedPageSongHandlers, songSelection } from "@/songs/mixedSongs";
import { selectableRow } from "@/selection/selectableRow";
import { useListSelection, type ListSelection } from "@/selection/useListSelection";
import { ArtistStatsBlock } from "@/stats/ArtistStatsBlock";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { useArtistKeptPage, type ArtistKeptPageShown } from "@/ytmusic/artistKeptPage";
import { useArtistSongsFinder, useYtArtistSection } from "@/ytmusic/artistSection";
import { useHeldSongs, useSongsInPlace } from "@/ytmusic/songsInPlace";
import { ytArtistNote, YtReleaseCard } from "@/ytmusic/YtArtistSection";
import { YtLookupFooter } from "@/ytmusic/YtLookupFooter";

/** A cover on one of the page's album shelves: a Library album, or a release only YouTube Music has. */
type AlbumCell =
  | { readonly kind: "library"; readonly album: AlbumRow }
  | { readonly kind: "yt"; readonly album: YtArtistAlbum }
  /** Skeleton tiles where YouTube Music's releases will go, while it's asked. */
  | { readonly kind: "skeleton" };

const SKELETON_CELL: AlbumCell = { kind: "skeleton" };

/**
 * A row of the Songs section: the Library's song, or a song of the artist YouTube Music adds,
 * with its rank under Popular (`artistSongOrder`).
 */
type PageSong = RankedArtistSong<NativeYtSong, SongRow>;

type Similar = SimilarArtistLink<ArtistRow>;

type PageItem = ArtistPageItem<AlbumCell, PageSong, Similar, YtArtistAbout>;

/** What the tabs add to the page's items: their heads, Discography's grid and About's parts. */
type Item =
  | PageItem
  | { readonly type: "songsHead"; readonly label: string }
  | { readonly type: "kinds" }
  | { readonly type: "grid"; readonly cells: readonly AlbumCell[]; readonly key: string }
  | { readonly type: "awards" }
  | { readonly type: "shows" }
  | { readonly type: "stats" }
  | { readonly type: "tabEnd" }
  /** Find in artist, at the top of the Popular and In Library tabs, under the tabs. */
  | { readonly type: "find" };

/** Discography's kinds, as its pills offer them. */
type ReleaseKind = "all" | "albums" | "singles" | "appearsOn";

/**
 * What the screen is: the artist's page, or their Songs screen, which its See
 * more opens (docs/spec.md › Artist songs).
 */
type ArtistView = "page" | "songs";

/** The artist page's songs are always in Popular order; the Songs screen has the chosen sort. */
const POPULAR: SongSort = { key: "popular", descending: false };

/** Neither Fans might also like nor About: no page kept, or its place taken by skeletons. */
const NOTHING_KEPT: ArtistKeptPageShown = { similar: [], about: null };

/** Space under an album shelf's row, before the next heading. */
const SHELF_GAP = CELL * 3;

/**
 * Height of an album shelf's row: the cover, the card's caption under it (a title line and an artist
 * line, global.css's body and footnote line heights, grown with the font) and the gap below.
 */
const shelfRowHeight = (fontScale: number): number =>
  COVER_ROW_TILE +
  CELL * 1.5 +
  Math.ceil(((22 + 18) * Math.max(1, fontScale)) / CELL) * CELL +
  SHELF_GAP;

/** What YouTube Music adds to the page once asked: the artist's releases and songs the Library lacks. */
interface YtAdditions {
  readonly albums: readonly YtArtistAlbum[];
  readonly singles: readonly YtArtistAlbum[];
  readonly songs: readonly NativeYtSong[];
}

const NO_ADDITIONS: YtAdditions = { albums: [], singles: [], songs: [] };

const libraryCell = (album: AlbumRow): AlbumCell => ({ kind: "library", album });

const cellKey = (cell: AlbumCell): string => {
  switch (cell.kind) {
    case "library":
      return `album-${cell.album.id}`;
    case "yt":
      return `yt-${cell.album.browseId}`;
    case "skeleton":
      return "skeleton";
  }
};

/**
 * The page's shelves and songs, the songs under [songsLabel]. While YouTube
 * Music is asked ([loading]), skeleton tiles follow the Library's albums where
 * its releases will go. Past the first [shown] songs, See more takes the
 * rest's place. After the songs come Fans might also like and About,
 * from the artist's [kept] YouTube Music page. While Find in artist narrows
 * the songs ([found]), only the songs found show.
 */
const artistItems = (
  detail: ArtistDetail,
  songs: readonly PageSong[],
  yt: YtAdditions,
  loading: boolean,
  songsLabel: string,
  { library }: Catalogue,
  found: readonly number[] | null,
  kept: ArtistKeptPageShown,
  shown: number,
): Item[] =>
  artistPageItems(
    [
      // YouTube Music's releases the Library lacks follow the Library's own, on one shelf.
      {
        label: library.albums,
        covers: [
          ...detail.albums.map(libraryCell),
          ...yt.albums.map((album): AlbumCell => ({ kind: "yt", album })),
          ...(loading ? [SKELETON_CELL] : []),
        ],
      },
      {
        label: library.singlesAndEps,
        covers: yt.singles.map((album): AlbumCell => ({ kind: "yt", album })),
      },
      { label: library.appearsOn, covers: detail.appearsOn.map(libraryCell) },
    ],
    songs,
    songsLabel,
    found,
    {
      similar: { label: library.fansAlsoLike, artists: kept.similar },
      ...(kept.about === null ? {} : { about: kept.about }),
    },
    shown,
  );

const itemKey = (item: Item): string => {
  switch (item.type) {
    case "songsHead":
      return `songs-head-${item.label}`;
    case "kinds":
      return "kinds";
    case "grid":
      return `grid-${item.key}`;
    case "awards":
    case "shows":
    case "stats":
    case "tabEnd":
    case "find":
      return item.type;
    case "section":
      return `section-${item.label}`;
    case "shelf":
      return `shelf-${item.label}`;
    case "similar":
      return "similar";
    case "about":
      return "about";
    case "more":
      return "more";
    case "song":
      return item.song.source === "library"
        ? String(item.song.track.id)
        : ytTrackId(item.song.song.videoId);
  }
};

/**
 * What can be checked on the page, in page order: the albums (their shelf,
 * then Appears on), then the songs it shows. Albums and songs check together.
 */
const selectableItems = (
  detail: ArtistDetail,
  songs: readonly PageSong[],
  yt: YtAdditions,
): MixedItem[] => [
  ...detail.albums.map(albumItem),
  ...yt.albums.map(ytAlbumItem),
  ...yt.singles.map(ytAlbumItem),
  ...detail.appearsOn.map(albumItem),
  ...songs.map(songItem),
];

const songItem = (row: PageSong): MixedItem =>
  row.source === "library" ? trackItem(row.track) : ytTrackItem(row.song);

/** The Songs screen's list: every song, or while Find narrows them, the songs found. */
const songItems = (songs: readonly PageSong[], found: readonly number[] | null): Item[] =>
  artistPageItems<AlbumCell, PageSong, Similar, YtArtistAbout>([], songs, "", found).filter(
    (item) => item.type === "song",
  );

/** [cells] two to a row, for Discography's grid. */
const gridRows = (cells: readonly AlbumCell[]): Item[] =>
  Array.from({ length: Math.ceil(cells.length / 2) }, (_, row) => {
    const pair = cells.slice(row * 2, row * 2 + 2);
    return { type: "grid" as const, cells: pair, key: pair.map(cellKey).join("+") };
  });

/**
 * An album shelf as one row of covers that scrolls sideways: Library albums
 * (tap opens, long-press the menu, selectable) and YouTube Music's releases
 * the Library lacks.
 */
function AlbumShelfRow({
  cells,
  selection,
  releases,
  integrated,
  height,
}: {
  cells: readonly AlbumCell[];
  selection: ListSelection<AlbumRow>;
  releases: ListSelection<YtArtistAlbum>;
  /** Whether the page is an integrated view: the albums open integrated. */
  integrated: boolean;
  height: number;
}) {
  return (
    <View style={{ height }}>
      <CoverRow staged>
        {cells.map((cell) => (
          <AlbumCellView
            key={cellKey(cell)}
            cell={cell}
            size={COVER_ROW_TILE}
            selection={selection}
            releases={releases}
            integrated={integrated}
          />
        ))}
      </CoverRow>
    </View>
  );
}

/** One cover of a shelf or of Discography's grid, at [size]. */
function AlbumCellView({
  cell,
  size,
  selection,
  releases,
  integrated,
}: {
  cell: AlbumCell;
  size: number;
  selection: ListSelection<AlbumRow>;
  releases: ListSelection<YtArtistAlbum>;
  integrated: boolean;
}) {
  const { strings } = useLocalisation();
  switch (cell.kind) {
    case "library": {
      const album = toAlbumSummary(cell.album);
      return (
        <LibraryAlbumCard
          albumId={cell.album.id}
          title={album.title}
          artist={album.albumArtist}
          artworkUri={album.artworkUri}
          size={size}
          {...selectableRow(
            cell.album,
            selection,
            () => openAlbum(cell.album.id, cell.album, { integrated }),
            (options) => openAlbumActions(cell.album, options),
          )}
        />
      );
    }
    case "yt":
      return <YtReleaseCard album={cell.album} size={size} selection={releases} />;
    case "skeleton":
      return (
        <SkeletonGroup label={strings.library.loadingAlbums}>
          <View className="flex-row" style={{ gap: grid.gutter }}>
            {Array.from({ length: SKELETON_TILES }, (_, index) => (
              <AlbumCardSkeleton key={index} size={size} />
            ))}
          </View>
        </SkeletonGroup>
      );
  }
}

/** The Songs screen's head: the artist's name as its title. */
function ArtistSongsHead({ artist }: { artist: ArtistRow }) {
  return (
    <View style={{ paddingTop: CELL, paddingBottom: CELL }}>
      <CompactTitleMark>
        <Text variant="title1" accessibilityRole="header" numberOfLines={2}>
          {artist.name}
        </Text>
      </CompactTitleMark>
    </View>
  );
}

/** The artist page's head: their image as a large circle, then their name. */
function ArtistHead({ artist }: { artist: ArtistRow }) {
  const { width } = useWindowDimensions();
  // Three fifths of the content width, on the cell grid.
  const size = Math.floor(((width - grid.margin * 2) * 0.6) / CELL) * CELL;
  return (
    <View className="items-center" style={{ gap: CELL * 2, paddingBottom: CELL * 2 }}>
      <ArtistImage artist={artist} size={size} large />
      <CompactTitleMark>
        <Text variant="title1" className="text-center" accessibilityRole="header" numberOfLines={2}>
          {artist.name}
        </Text>
      </CompactTitleMark>
    </View>
  );
}

/** What the screen shows: the artist, and their page once it is read. */
interface Shown {
  readonly artist: ArtistRow;
  /** Undefined until the page is read; the head doesn't wait for it. */
  readonly detail: ArtistDetail | undefined;
}

/** The page before it's read: the artist alone, no albums or songs yet. */
const unread = (artist: ArtistRow): ArtistDetail => ({
  artist,
  albums: [],
  appearsOn: [],
  songs: [],
});

const selectedSong = (item: Item): MixedItem | null =>
  item.type !== "song"
    ? null
    : item.song.source === "library"
      ? trackItem(item.song.track)
      : ytTrackItem(item.song.song);

function ArtistContent({
  shown,
  openedIntegrated,
  view,
}: {
  shown: Shown;
  openedIntegrated: boolean;
  view: ArtistView;
}) {
  const { strings } = useLocalisation();
  const songsView = view === "songs";
  const loaded = shown.detail !== undefined;
  const detail = useMemo(() => shown.detail ?? unread(shown.artist), [shown.detail, shown.artist]);
  const list = useRef<LegendListRef>(null);
  const { width, fontScale } = useWindowDimensions();
  const tile = gridTile(width);
  const insets = useSafeAreaInsets();
  // Back's bar over the hero: the pinned tabs sit right under it.
  const headerHeight = insets.top + 4 + CELL * 6;
  const [introHeight, setIntroHeight] = useState(0);
  const shelfHeight = shelfRowHeight(fontScale);
  const similarRow = similarArtistsRowHeight(fontScale);
  const bottomInset = useChromeInset();
  // The releases among these the Library has aren't YouTube Music's to add.
  const libraryAlbums = useMemo(
    () => [...detail.albums, ...detail.appearsOn],
    [detail.albums, detail.appearsOn],
  );
  // The artist's songs YouTube Music added that the page has shown keep their rows this visit.
  const holding = useHeldSongs();
  // Asked on its own while the page may go online (`useYtOnlineAllowed`); nothing shows until
  // the page is read.
  const yt = useYtArtistSection(
    detail.artist.name,
    detail.artist.id,
    libraryAlbums,
    openedIntegrated,
    holding.held,
    loaded,
  );
  const ytView = loaded ? yt.view : null;
  const ytShelves = loaded ? yt.shelves : null;
  const integrated = loaded && yt.integrated;
  // The page lists the artist's songs by popularity whatever the sort chosen for artists; the
  // Songs screen in that sort (Popular by default). `artistSongOrder` below ranks them by
  // YouTube Music's list once it's known.
  const chosenSort = useSongSort("artist");
  // The Popular tab has the sort the Songs screen had (Popular first and the default).
  const sort = chosenSort;
  const songs = useMemo(() => sortSongs(detail.songs, sort), [detail.songs, sort]);
  // Under Popular with the list known: the songs read "Popular" and carry their ranks.
  const byPopularity = sort.key === "popular" && yt.popular !== null;
  const additions = useMemo((): YtAdditions => {
    if (ytView === null || ytShelves === null) return NO_ADDITIONS;
    const missing = (kind: "albums" | "singles") =>
      ytShelves
        .find((shelf) => shelf.kind === kind)
        ?.releases.filter((release) => release.library === null)
        .map((release) => release.album) ?? [];
    return { albums: missing("albums"), singles: missing("singles"), songs: ytView.songs };
  }, [ytView, ytShelves]);
  // A finished download keeps its row, now the Library's file, until the page is opened again,
  // and the Library's songs above leave that file out. The page's own songs are looked in
  // first, so whichever of them and the shared finder follows the download first, it shows once.
  const find = useArtistSongsFinder(songs, yt.find);
  const placed = useSongsInPlace(holding, additions.songs, find);
  const librarySongs = useMemo(
    () => (placed.tracks.size === 0 ? songs : songs.filter((song) => !placed.tracks.has(song.id))),
    [songs, placed.tracks],
  );
  // Popular ranks by the saved list, merging the visible online list in. Other sorts keep their
  // existing order. Playback and displayed rows use this same Core result.
  const onlineSongsShown = integrated && yt.find !== null && ytView?.toggle === "online";
  const orderedSongs = useMemo(
    () =>
      artistSongOrder(
        [...librarySongs.map((track) => ({ source: "library" as const, track })), ...placed.songs],
        yt.popular,
        { sort: sort.key, online: onlineSongsShown },
      ),
    [librarySongs, placed.songs, yt.popular, sort.key, onlineSongsShown],
  );
  // While YouTube Music is asked, skeletons stand where its releases and songs will go, and the
  // list In Library looks at isn't settled.
  const ytLoading = ytView?.note === "loading";
  // In Library, for this visit of the page and its Songs screen: offered while the list mixes
  // the Library's songs with streams, it narrows every row, count and play below.
  const inLibrary = useInLibrary(String(detail.artist.id), orderedSongs, loaded && !ytLoading);
  // The tabs replace the pill on the page: In Library is a tab of its own.
  const favoriteVideos = useFavoriteWithoutFileVideos();
  const libraryOnly = useMemo(
    () => inLibraryFilter(orderedSongs, favoriteVideos, true),
    [orderedSongs, favoriteVideos],
  );
  const [chosenTab, setTab] = useState<ArtistTab>("popular");
  const [kind, setKind] = useState<ReleaseKind>("all");
  const popularLabel = yt.popular !== null ? strings.library.popular : strings.library.songs;
  // In Library shows while the list mixes the Library's songs with streams; without YouTube
  // Music's list the Popular tab is the Library's songs, so it would say the same.
  const tabs = useMemo(
    () =>
      [
        { tab: "popular" as const, label: popularLabel },
        { tab: "discography" as const, label: strings.library.discography },
        ...(libraryOnly.offered && loaded && !ytLoading
          ? [{ tab: "inLibrary" as const, label: strings.library.inLibrary }]
          : []),
        { tab: "about" as const, label: strings.library.about },
      ] satisfies { tab: ArtistTab; label: string }[],
    [popularLabel, strings, libraryOnly.offered, loaded, ytLoading],
  );
  const tab = tabs.some((entry) => entry.tab === chosenTab) ? chosenTab : "popular";
  const pageSongs = songsView
    ? inLibrary.rows
    : tab === "inLibrary"
      ? libraryOnly.rows
      : tab === "popular"
        ? orderedSongs
        : [];
  // Play and Shuffle play the tab's songs; Discography and About play Popular's.
  const playSongs = tab === "inLibrary" ? libraryOnly.rows : orderedSongs;
  const narrowed = songsView && inLibrary.narrowed;
  const filter = songsView ? inLibrary.pill : null;
  // Play, Shuffle and rows play this list by one rule (`playPage`): with YouTube Music's songs
  // on the page (an integrated view) the mixed list, the Library's files and the artist's songs
  // streamed; otherwise the Library's songs alone.
  // Fans might also like and About, from the artist's YouTube Music page: looked up once the
  // page is read and the screen has settled, never before the songs and albums. While
  // YouTube Music's songs are on their way, their skeletons follow the songs instead.
  // The Songs screen has neither, and looks nothing up.
  const keptPage = useArtistKeptPage(detail.artist.name, loaded && !songsView, yt);
  const kept = ytLoading || songsView ? NOTHING_KEPT : keptPage;
  // Find in artist narrows the songs on the page, the Library's or the mixed list with Online.
  const findInArtist = useFindInLegendList(list, pageSongs, entryText, true);
  const { found } = findInArtist;
  const { scroll, listProps } = useListScroll(findInArtist.initialOffset);
  // A tab changed while the tabs are pinned opens at its top, right under them.
  const changeTab = useCallback(
    (next: ArtistTab) => {
      const pinnedAt = introHeight - headerHeight;
      if (scroll.get() > pinnedAt)
        void list.current?.scrollToOffset({ offset: pinnedAt, animated: false });
      setKind("all");
      setTab(next);
    },
    [introHeight, headerHeight, scroll],
  );
  useCompactTitleList({ list, find: findInArtist, scroll });
  // The songs' heading counts the whole list as it stands, the cut's hidden songs included.
  const heading = strings.library.countedHeading(
    byPopularity ? strings.library.popular : strings.library.songs,
    pageSongs.length,
  );
  const awards = useArtistAwards(detail.artist.name);
  const releases = useMemo((): Record<ReleaseKind, readonly AlbumCell[]> => {
    const albums = [
      ...detail.albums.map(libraryCell),
      ...additions.albums.map((album): AlbumCell => ({ kind: "yt", album })),
    ];
    const singles = additions.singles.map((album): AlbumCell => ({ kind: "yt", album }));
    const appearsOn = detail.appearsOn.map(libraryCell);
    return { all: [...albums, ...singles, ...appearsOn], albums, singles, appearsOn };
  }, [detail.albums, detail.appearsOn, additions]);
  const kinds = useMemo(
    () =>
      (
        [
          { kind: "all", label: strings.library.allReleases },
          { kind: "albums", label: strings.library.albums },
          { kind: "singles", label: strings.library.singlesAndEps },
          { kind: "appearsOn", label: strings.library.appearsOn },
        ] satisfies { kind: ReleaseKind; label: string }[]
      ).filter((entry) => entry.kind === "all" || releases[entry.kind].length > 0),
    [strings, releases],
  );
  const items = useMemo((): Item[] => {
    if (songsView) return songItems(pageSongs, found);
    switch (tab) {
      case "popular":
        return [{ type: "find" }, ...songItems(pageSongs, found)];
      case "discography":
        return [{ type: "kinds" }, ...gridRows(releases[kind])];
      case "inLibrary":
        return [
          ...(found === null && detail.albums.length > 0
            ? [
                { type: "section" as const, label: strings.library.yourAlbums },
                {
                  type: "shelf" as const,
                  label: strings.library.yourAlbums,
                  covers: detail.albums.map(libraryCell),
                },
              ]
            : []),
          ...(found === null
            ? [
                {
                  type: "songsHead" as const,
                  label: strings.library.countedHeading(
                    strings.library.yourSongs,
                    pageSongs.length,
                  ),
                },
              ]
            : []),
          { type: "find" },
          ...songItems(pageSongs, found),
        ];
      case "about":
        return [
          ...(kept.about === null ? [] : [{ type: "about" as const, about: kept.about }]),
          { type: "awards" },
          { type: "shows" },
          { type: "stats" },
          ...(kept.similar.length === 0
            ? []
            : [
                { type: "section" as const, label: strings.library.fansAlsoLike },
                {
                  type: "similar" as const,
                  label: strings.library.fansAlsoLike,
                  artists: kept.similar,
                },
              ]),
          { type: "tabEnd" },
        ];
    }
  }, [songsView, pageSongs, found, tab, heading, releases, kind, detail.albums, strings, kept]);
  // The songs the screen shows: past the page's cut they're the Songs screen's to show.
  const shownSongs = pageSongs;
  // Albums and songs select together; the bar acts on them in page order.
  const selectable = useMemo(
    () => (songsView ? shownSongs.map(songItem) : selectableItems(detail, shownSongs, additions)),
    [songsView, detail, shownSongs, additions],
  );
  const page = useListSelection({ items: selectable, keyOf: mixedItemKey, target: mixedTarget });
  const albumSelection = useMemo(() => albumSelectionOf(page), [page]);
  const releaseSelection = useMemo(() => ytAlbumSelectionOf(page), [page]);
  const rowSelection = useMemo(() => songSelection(page, selectedSong), [page]);
  const { selecting } = page;
  const context = useMemo(
    () => ({ kind: "artist", id: String(detail.artist.id) }) as const,
    [detail.artist.id],
  );

  const source = useCallback(
    (item: Item): SongListEntry | null => {
      if (item.type !== "song") return null;
      const rank = item.song.popularRank;
      const leading =
        byPopularity && item.song.source === "library"
          ? rank === undefined
            ? { kind: "trackNumber" as const }
            : { kind: "rank" as const, number: rank }
          : rank === undefined
            ? { kind: "cover" as const }
            : { kind: "rank" as const, number: rank };
      return mixedSongEntry(item.song, { leading, kindLine: true });
    },
    [byPopularity],
  );
  const renderSlot = useCallback(
    ({ item }: { item: Item }) => {
      if (item.type === "section") return <TitleHead label={item.label} />;
      if (item.type === "shelf")
        return (
          <AlbumShelfRow
            key={item.label}
            cells={item.covers}
            selection={albumSelection}
            releases={releaseSelection}
            integrated={integrated}
            height={shelfHeight}
          />
        );
      if (item.type === "similar")
        return (
          <SimilarArtistsRow artists={item.artists} height={similarRow} selecting={selecting} />
        );
      if (item.type === "about") return <ArtistAbout about={item.about} heading={songsView} />;
      if (item.type === "songsHead") return <SongsHeadRow label={item.label} sort={null} />;
      if (item.type === "kinds")
        return <ReleaseKindPills kinds={kinds} current={kind} onChange={setKind} />;
      if (item.type === "grid")
        return (
          <ReleaseGridRow>
            {item.cells.map((cell) => (
              <AlbumCellView
                key={cellKey(cell)}
                cell={cell}
                size={tile}
                selection={albumSelection}
                releases={releaseSelection}
                integrated={integrated}
              />
            ))}
          </ReleaseGridRow>
        );
      if (item.type === "awards") return <ArtistAwards awards={awards} />;
      if (item.type === "shows") return <ArtistShows name={detail.artist.name} />;
      if (item.type === "stats")
        return loaded ? (
          <ArtistStatsBlock artistId={detail.artist.id} songs={detail.songs} />
        ) : null;
      if (item.type === "tabEnd") return <View style={{ height: CELL * 3 }} />;
      if (item.type === "find")
        return (
          <View
            className="flex-row items-center"
            style={{ paddingTop: CELL * 2, paddingBottom: CELL, gap: CELL }}
          >
            <View className="flex-1">
              <FindField find={findInArtist} of="artist" />
            </View>
            <SongSortButton kind="artist" />
          </View>
        );
      if (item.type === "more")
        return (
          <SeeMoreRow
            onPress={() => openArtistSongs(detail.artist.id, { integrated: openedIntegrated })}
          />
        );
      return null;
    },
    [
      albumSelection,
      releaseSelection,
      integrated,
      shelfHeight,
      similarRow,
      selecting,
      detail.artist.id,
      detail.artist.name,
      detail.songs,
      openedIntegrated,
      songsView,
      kinds,
      kind,
      tile,
      awards,
      loaded,
      findInArtist,
    ],
  );
  // About's height follows its text, so the list measures it.
  const slotSize = useCallback(
    (item: Item): number | undefined =>
      item.type === "section" ||
      item.type === "similar" ||
      item.type === "more" ||
      item.type === "shelf"
        ? artistSlotSize(
            item.type,
            titleHeadHeight(fontScale),
            similarRow,
            SEE_MORE_ROW,
            shelfHeight,
          )
        : undefined,
    [shelfHeight, similarRow, fontScale],
  );

  // With Online and an answer found, the counts take in what YouTube Music adds to the page.
  const local = {
    albums: detail.artist.albumCount,
    songs: loaded ? songs.length : detail.artist.trackCount,
  };
  const merged = loaded ? yt.counts(local) : local;
  // In Library counts the songs it keeps.
  const counts = narrowed ? { ...merged, songs: pageSongs.length } : merged;
  const line = [
    counts.albums > 0 ? strings.library.albumCount(counts.albums) : null,
    songCount(counts.songs, strings),
  ]
    .filter((part) => part !== null)
    .join(" · ");

  // The sort is the Songs screen's: the page's songs are always by popularity.
  const head = songsView ? (
    <>
      <ArtistSongsHead artist={detail.artist} />
      <ListIntro
        line={strings.library.countedHeading(strings.library.songs, pageSongs.length)}
        songs={loaded ? songs : undefined}
        mixed={loaded ? pageSongs : undefined}
        context={context}
        sortControl={<SongSortButton kind="artist" />}
        filter={filter}
      />
    </>
  ) : (
    <>
      <View onLayout={(event) => setIntroHeight(event.nativeEvent.layout.height)}>
        <ArtistHero artist={detail.artist} />
        <View style={{ paddingTop: CELL * 2 }}>
          <FollowArtistIntro
            artist={detail.artist}
            line={line}
            songs={loaded ? songs : undefined}
            mixed={loaded ? playSongs : undefined}
            context={context}
            filter={null}
          />
        </View>
      </View>
      <View style={{ marginHorizontal: -grid.margin }}>
        <ArtistTabBar tabs={tabs} current={tab} onChange={changeTab} />
      </View>
    </>
  );
  // Past the page's cut, skeleton rows for YouTube Music's songs would have no place to show.
  const songSkeletons = songsView || found !== null || pageSongs.length < ARTIST_PAGE_SONGS;

  return (
    <View className="flex-1">
      <FindFrame find={songsView ? findInArtist : { ...findInArtist, pinned: false }} of="artist">
        <SongList
          {...listProps}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ref={list}
          className="flex-1"
          stagedRows
          data={items}
          keyExtractor={itemKey}
          song={source}
          context={context}
          renderSlot={renderSlot}
          slotType={(item) => item.type}
          slotSize={slotSize}
          extraData={{
            albumSelection,
            releaseSelection,
            integrated,
            shelfHeight,
            similarRow,
            selecting,
          }}
          selection={rowSelection}
          onPlay={(item) => {
            if (item.type === "song") void playPage(pageSongs, item.index, context);
          }}
          {...mixedPageSongHandlers}
          contentContainerStyle={{
            paddingHorizontal: grid.margin,
            paddingBottom: bottomInset,
            minHeight: findInArtist.minHeight,
          }}
          initialScrollOffset={songsView ? findInArtist.initialScrollOffset : undefined}
          ListHeaderComponent={
            // YouTube Music's songs still on their way stand under the skeletons, not "No songs match".
            <CompactTitleHead>
              {songsView ? (
                <FindHead find={findInArtist} header={head} of="artist" allRead={!ytLoading} />
              ) : (
                head
              )}
            </CompactTitleHead>
          }
          ListFooterComponent={
            !songsView && tab !== "popular" ? null : ytView === null ? null : ytView.note ===
              "loading" ? (
              songSkeletons ? (
                <TrackSkeletons leading="card" />
              ) : null
            ) : (
              <YtLookupFooter
                note={ytView.note === null ? null : ytArtistNote(ytView.note, strings)}
              />
            )
          }
        />
      </FindFrame>
      {!songsView && (
        <PinnedTabs scroll={scroll} from={introHeight - headerHeight} top={headerHeight}>
          <ArtistTabBar tabs={tabs} current={tab} onChange={changeTab} />
        </PinnedTabs>
      )}
    </View>
  );
}

/**
 * The tab bar pinned under Back once the page's own has scrolled up to it ([from], in the list's
 * scroll), so the tabs stay in reach however far a tab's list goes.
 */
function PinnedTabs({
  scroll,
  from,
  top,
  children,
}: {
  scroll: ReturnType<typeof useListScroll>["scroll"];
  from: number;
  top: number;
  children: React.ReactNode;
}) {
  const style = useAnimatedStyle(() => {
    const pinned = from > 0 && scroll.get() >= from;
    return { opacity: pinned ? 1 : 0, transform: [{ translateY: pinned ? 0 : -10000 }] };
  });
  return (
    <Animated.View
      style={[
        { position: "absolute", top, left: 0, right: 0, zIndex: 1, height: ARTIST_TAB_BAR + 1 },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

/**
 * An artist: their albums, the albums they appear on (each shelf one row of
 * covers that scrolls sideways) and their songs. While YT Music is on and the
 * page may go online (`useYtOnlineAllowed`), the releases and every song
 * YouTube Music has of theirs that the Library lacks join the albums and
 * songs by themselves, and Play, Shuffle and taps play the mixed list;
 * otherwise the page shows the Library alone. After the songs come Fans
 * might also like and About, from the artist's YouTube Music page, found by
 * name once and kept (`useArtistKeptPage`); with no page kept there is neither.
 * Find in artist, over the
 * page, narrows the songs shown (the shelves, the head and those two step aside). Opened
 * from a list that knows the artist, the head is there on the first frame and
 * the rest follows once read.
 */
export default function ArtistScreen() {
  return <ArtistScreenOf view="page" />;
}

/**
 * An artist's Songs screen, which their page's See more opens on the same
 * stack (`openArtistSongs`): the artist's name over "Songs · 42", Play,
 * Shuffle, the sort and every song in the sort chosen for artists, with Find
 * in artist and selection. It shares the page's sort and online read
 * (`artistVisit`).
 */
export function ArtistSongsScreen() {
  return <ArtistScreenOf view="songs" />;
}

function ArtistScreenOf({ view }: { view: ArtistView }) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const artistId = parseId(id);
  const detail = useArtist(artistId);
  useScreenContent(detail !== undefined);
  const known = useKnownRow("artist", artistId);
  const openedIntegrated = useOpenedIntegrated();
  const shown: Shown | null | undefined =
    detail === undefined
      ? known === undefined
        ? undefined
        : { artist: known, detail: undefined }
      : detail === null
        ? null
        : { artist: detail.artist, detail };
  return (
    <DetailFrame
      detail={shown}
      noun="artist"
      compactTitle={({ artist }) => artist.name}
      overlayHeader={view === "page"}
      cover={({ artist }) => artist.artworkPath}
    >
      {(artist) => <ArtistContent shown={artist} openedIntegrated={openedIntegrated} view={view} />}
    </DetailFrame>
  );
}

function FollowArtistIntro({
  artist,
  ...props
}: React.ComponentProps<typeof ListIntro> & { artist: ArtistRow }) {
  const follow = useFollowAction(artist);
  // Follow as its label, "Follow" or "Following", on a pill at the count line's end.
  return (
    <ListIntro
      {...props}
      last={null}
      sortControl={
        <TextButton
          variant="pill"
          tone="primary"
          label={follow.label}
          accessibilityLabel={follow.accessibilityLabel}
          onPress={follow.onPress}
          hitSlop={{ top: CELL, bottom: CELL }}
          style={{ minHeight: CELL * 4, paddingHorizontal: CELL * 2 }}
        />
      }
    />
  );
}
