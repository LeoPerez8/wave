import {
  ICON,
  artistTabItems,
  artistTabScroll,
  artistTabsMinHeight,
  chooseArtistTab,
  discoverTrackId,
  artistLibraryRows,
  type ArtistReleaseKind,
  type ArtistTab,
  type ArtistTabItem,
  type ArtistTabsInput,
  type Catalogue,
  type FollowShow,
  type QueueContext,
  type SimilarArtistLink,
  type YtArtistAbout,
  type YtArtistAlbum,
  type MixedSong,
} from "@wave/core";
import type { LegendListRef } from "@legendapp/list/react-native";
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";

import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import { useFlightRows } from "@/catalog/albumOpening";
import { heroPhoto } from "@/catalog/artistHero";
import { Hairline } from "@/catalog/Hairline";
import { TextButton } from "@/components/TextButton";
import { Text } from "@/components/Text";
import { TitleHead, titleHeadHeight } from "@/catalog/TitleHead";
import { COVER_ROW_TILE, CoverRow } from "@/catalog/CoverRow";
import { CELL, FOOTNOTE_LINE, grid, twoLineRowHeight } from "@/catalog/grid";
import { TrackSkeletons } from "@/catalog/Skeletons";
import { useChromeInset } from "@/chrome/chrome";
import { CompactTitleHead, useCompactTitleList } from "@/components/CompactTitle";
import { useOverlayHeaderHeight } from "@/components/ScreenHeader";
import { useListScroll } from "@/lib/useListScroll";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { openAlbumActions } from "@/playback/ActionsMenu";
import type { ActionItems } from "@/playback/actionTargets";
import { playPage } from "@/playback/actions";
import {
  albumItem,
  mixedItemKey,
  trackItem,
  ytAlbumItem,
  ytTrackItem,
  type MixedItem,
} from "@/playback/mixedItems";
import { albumSelectionOf, ytAlbumSelectionOf } from "@/selection/mixedSelection";
import { dragRowsThrough } from "@/selection/dragRows";
import { selectableRow } from "@/selection/selectableRow";
import { useDragSelect } from "@/selection/useDragSelect";
import { useKeptItems } from "@/selection/useKeptItems";
import { useListSelection, type ListSelection } from "@/selection/useListSelection";
import { mixedPageSongHandlers, songSelection } from "@/songs/mixedSongs";
import { occurrenceKeys } from "@/songs/songRowState";
import { SongList } from "@/songs/SongList";
import type { SongListEntry } from "@/songs/songListSources";
import { useLocalisation } from "@/localisation/localisation";
import type { Arrival } from "@/motion/lateContent";
import { useReducedMotion } from "@/motion/motionDuration";
import { usePageFlight } from "@/motion/pageFlight";
import { useRowArrivals } from "@/motion/rowArrivals";
import { YtReleaseCard } from "@/ytmusic/YtArtistSection";
import type { AlbumRow, ArtistRow, SongRow } from "@wave/client";

import { toAlbumSummary } from "./AlbumGrid";
import { artistSlotSize } from "./artistSlotSize";
import { ArtistAbout } from "./ArtistAbout";
import { ArtistAwards } from "./ArtistAwards";
import { ArtistShowsList } from "./ArtistShows";
import {
  ArtistTabBar,
  PinnedArtistTabBar,
  ReleaseGridRow,
  ReleaseGridSkeletons,
  ReleaseKindPills,
  releaseTile,
} from "./ArtistTabs";
import { ArtistTabSwipe } from "./ArtistTabSwipe";
import { useFavoriteWithoutFileVideos } from "./favorites";
import {
  entryText,
  FIND_FIELD_HEIGHT,
  FindField,
  NoMatch,
  useFindInLegendList,
} from "./FindInPlaylist";
import { LibraryAlbumCard } from "./LibraryAlbumCard";
import { discographyCardDetail, ytDiscographyKind } from "./discographyCardDetail";
import { openAlbum, openArtistSongs } from "./routes";
import { SEE_MORE_ROW } from "./SeeMoreRow";
import { SimilarArtistsRow, similarArtistsRowHeight } from "./SimilarArtistsRow";
import { SongSortButton } from "./SongSortButton";

/**
 * A cover in Discography's grid or on In Library's Your albums: a Library album, or a release
 * only YouTube Music has, with the year Core orders them by.
 */
export type AlbumCell = { readonly year: number | null } & (
  | {
      readonly kind: "library";
      readonly album: AlbumRow;
      readonly appearsOn?: boolean;
      /** YT Music's release kind when this local album matched a streamed artist card. */
      readonly releaseKind?: "album" | "single" | "ep" | null;
    }
  | { readonly kind: "yt"; readonly album: YtArtistAlbum; readonly shelf: "albums" | "singles" }
);

/** A Library album as a cover. */
export const libraryCell = (album: AlbumRow, appearsOn = false): AlbumCell => ({
  kind: "library",
  album,
  year: album.year,
  appearsOn,
});

/** A release only YouTube Music has as a cover. */
export const ytCell = (
  album: YtArtistAlbum,
  shelf: "albums" | "singles" = "albums",
): AlbumCell => ({
  kind: "yt",
  album,
  year: album.year,
  shelf,
});

/** A song of an artist page's tabs: the Library's or a stream, as either page lists them. */
export type ArtistPageSong = MixedSong<NativeYtSong, SongRow>;

/**
 * An artist page's count line under its hero: "10 albums · 85 songs", the albums left out when
 * there are none.
 */
const artistCountLine = (
  counts: { readonly albums: number; readonly songs: number },
  strings: Catalogue,
): string =>
  [
    counts.albums > 0 ? strings.library.albumCount(counts.albums) : null,
    strings.library.songCount(counts.songs),
  ]
    .filter((part) => part !== null)
    .join(" · ");

/**
 * The Library subset of the artist page, including pages with only local songs: a favorite
 * without a file counts, so a song starred, unstarred or downloaded joins or leaves the tab.
 */
export function useArtistInLibrary<S extends ArtistPageSong>(
  songs: readonly S[],
): ArtistTabsKnown<S>["inLibrary"] {
  const favoriteVideos = useFavoriteWithoutFileVideos();
  return useMemo(() => {
    const rows = artistLibraryRows(songs, favoriteVideos);
    return { offered: rows.length > 0, rows };
  }, [songs, favoriteVideos]);
}

type Similar = SimilarArtistLink<ArtistRow>;

/**
 * An entry of the open tab's list (Core's `artistTabItems`), or the page's quiet line after
 * Popular's. As a row it changes in the same commit as the songs over it: Legend List draws its own
 * footer a commit before its rows, which put the line over them (#3358).
 */
type Item<S extends ArtistPageSong> =
  ArtistTabItem<S, Similar, YtArtistAbout, AlbumCell> | { readonly type: "footer" };

/** What the page knows for Core's `artistTabItems`; the tab, its kind pill and Find are the list's. */
export type ArtistTabsKnown<S extends ArtistPageSong> = Omit<
  ArtistTabsInput<S, Similar, YtArtistAbout, AlbumCell>,
  "songsOnly" | "pageCount" | "chosen" | "found" | "releaseKind" | "shows"
>;

/** Space under In Library's Your albums row, before the next heading. */
const SHELF_GAP = CELL * 3;

/**
 * Height of Your albums' row: the cover, the card's caption under it (a title line and an artist
 * line, global.css's body and footnote line heights, grown with the font) and the gap below.
 */
const shelfRowHeight = (fontScale: number): number =>
  COVER_ROW_TILE +
  CELL * 1.5 +
  Math.ceil(((22 + 18) * Math.max(1, fontScale)) / CELL) * CELL +
  SHELF_GAP;

/** The head's tab bar: its tabs' touch target and the gap under them. */
const ARTIST_TAB_BAR = CELL * 6.5;
/** The least the slots that measure themselves on Home take: their link's target, then their lines. */
const LEAST_SLOT: { readonly [type: string]: number | undefined } = {
  librarySummary: CELL * 2 + CELL * 6 + FOOTNOTE_LINE,
  find: CELL * 6 + CELL * 3 + FIND_FIELD_HEIGHT,
};

const cellKey = (cell: AlbumCell): string =>
  cell.kind === "library" ? `album-${cell.album.id}` : `yt-${cell.album.browseId}`;

const cellItem = (cell: AlbumCell): MixedItem =>
  cell.kind === "library" ? albumItem(cell.album) : ytAlbumItem(cell.album);

const songItem = (row: ArtistPageSong): MixedItem =>
  row.source === "library" ? trackItem(row.track) : ytTrackItem(row.song);

/**
 * What can be checked in the open tab, in its order: Discography's covers, or the tab's songs
 * after In Library's Your albums ([albums]).
 */
const selectableItems = <S extends ArtistPageSong>(
  items: readonly Item<S>[],
  albums: readonly AlbumCell[],
): MixedItem[] =>
  items.flatMap((item) => {
    switch (item.type) {
      case "releaseShelf": {
        const seen = new Set(albums.map(cellKey));
        return item.covers.filter((cell) => !seen.has(cellKey(cell))).map(cellItem);
      }
      case "covers":
        return item.covers.map(cellItem);
      case "albums":
        return albums.map(cellItem);
      case "song":
        return [songItem(item.song)];
      default:
        return [];
    }
  });

/** The covers' selection on the Songs page, which shows none. */
const NO_COVERS_SELECTION: ListSelection<MixedItem> = {
  selecting: false,
  selection: null,
  isChecked: () => false,
  start: () => undefined,
  toggle: () => undefined,
  end: () => undefined,
  set: () => undefined,
};

const selectedSong = <S extends ArtistPageSong>(item: Item<S>): MixedItem | null =>
  item.type === "song" ? songItem(item.song) : null;

/**
 * A cover at [size]: a Library album (tap opens it, long-press its menu, selectable) or a
 * release only YouTube Music has, which opens its YouTube Music album.
 */
function ReleaseCell({
  cell,
  size,
  selection,
  releases,
  integrated,
  discography = false,
}: {
  cell: AlbumCell;
  size: number;
  selection: ListSelection<AlbumRow>;
  releases: ListSelection<YtArtistAlbum>;
  /** Whether the page is an integrated view: the albums open integrated. */
  integrated: boolean;
  /** Only Discography replaces the redundant artist credit with release metadata. */
  discography?: boolean;
}) {
  const { strings } = useLocalisation();
  if (cell.kind === "yt")
    return (
      <YtReleaseCard
        album={cell.album}
        size={size}
        selection={releases}
        detail={
          discography
            ? discographyCardDetail(cell.year, ytDiscographyKind(cell.album, cell.shelf), strings)
            : undefined
        }
      />
    );
  const album = toAlbumSummary(cell.album);
  return (
    <LibraryAlbumCard
      albumId={cell.album.id}
      title={album.title}
      artist={album.albumArtist}
      artworkUri={album.artworkUri}
      size={size}
      line={
        discography
          ? discographyCardDetail(
              cell.year,
              cell.releaseKind === undefined ? "album" : cell.releaseKind,
              strings,
              cell.appearsOn ? album.albumArtist : null,
            )
          : undefined
      }
      {...selectableRow(
        cell.album,
        selection,
        () => openAlbum(cell.album.id, cell.album, { integrated }),
        (options) => openAlbumActions(cell.album, options),
      )}
    />
  );
}

const STATS_VISIBILITY = { itemVisiblePercentThreshold: 0 };

/**
 * An artist page's list under its head (docs/spec.md › Artist page), the Library's and YouTube
 * Music's alike: [head], then the tab bar, then the open tab's items as Core's `artistTabItems`
 * lays them out over what the page knows ([known]). The list owns the visit's tab (Home as it
 * opens), Discography's kind pill, Find in artist over the open tab's songs, and the selection
 * over the open tab's items, which a tab change ends. Scrolled past, the tabs pin under Back,
 * and a sideways swipe across the content changes tabs (`ArtistTabSwipe`). Its screen is a
 * `CompactTitleFrame` with Back laid over the head.
 */
export function ArtistTabsList<S extends ArtistPageSong>({
  known,
  head,
  context,
  entry,
  yourAlbums,
  integrated,
  shows,
  stats,
  popularFooter = null,
  target,
  sortable = true,
  rankedPopular = false,
  reading = false,
  arrival,
}: {
  known: ArtistTabsKnown<S>;
  /** The page's head over the tab bar, given the list Play and Shuffle play in the open tab. */
  head: ((play: readonly S[]) => ReactNode) | null;
  context: QueueContext;
  /** A song's row. */
  entry: (song: S) => SongListEntry;
  /** In Library's Your albums: the artist's albums in the Library. */
  yourAlbums: readonly AlbumCell[];
  /** Whether the page is an integrated view: its albums open integrated. */
  integrated: boolean;
  /** The artist's upcoming shows, in About. */
  shows: readonly FollowShow[];
  /** About's Stats block, where the page has one (the Library's). */
  stats?: ReactNode;
  /** Under Popular's list: the page's quiet line. */
  popularFooter?: ReactElement | null;
  /** What the selection bar acts on. */
  target: (items: readonly MixedItem[]) => ActionItems;
  /** Whether the songs tabs offer the sort chosen for artists beside Find (the Library's page). */
  sortable?: boolean;
  /** Whether Popular's rows lead with their rank before the cover, as its skeletons then do. */
  rankedPopular?: boolean;
  /** Whether the page is still being read: what comes lands together, with [arrival]. */
  reading?: boolean;
  arrival?: Arrival | undefined;
}) {
  const { strings } = useLocalisation();
  const list = useRef<LegendListRef>(null);
  const { fontScale, width, height } = useWindowDimensions();
  // Back's bar laid over the hero, and the head's tab bar's top in the list once it's measured:
  // past it, the tabs pin under Back.
  const headerHeight = useOverlayHeaderHeight();
  const [barTop, setBarTop] = useState(0);
  const tile = releaseTile(width);
  const shelfHeight = shelfRowHeight(fontScale);
  const similarRow = similarArtistsRowHeight(fontScale);
  const bottomInset = useChromeInset();
  // Each opening starts on Home; the tab holds while the page stays on the stack.
  const [chosenTab, setTab] = useState<ArtistTab>("popular");
  // Discography opens on All, and keeps the kind chosen for the visit.
  const [releaseKind, setReleaseKind] = useState<ArtistReleaseKind>("all");
  const [pageCount, setPageCount] = useState(1);
  const songsOnly = head === null;
  const tabInput = useMemo(
    () => ({ ...known, songsOnly, chosen: chosenTab, releaseKind, shows: shows.length > 0 }),
    [known, songsOnly, chosenTab, releaseKind, shows.length],
  );
  // The open tab's songs, which Find searches: what it plays (Core's `artistTabItems`).
  const tabPlay = useMemo(
    () => (songsOnly ? known.songs : artistTabItems({ ...tabInput, found: null }).play),
    [tabInput, songsOnly, known.songs],
  );
  // Find in artist narrows the songs tab, its field in the tab under the tabs, never pinned.
  const findInArtist = useFindInLegendList(list, tabPlay, entryText, true, true);
  const { found } = findInArtist;
  const { scroll, scrollRef, listProps } = useListScroll(findInArtist.initialOffset);
  // The head stays while Find narrows: the list opens at its top, and the name is the title.
  useCompactTitleList({ list, find: null, scroll });
  const view = useMemo(
    () => artistTabItems({ ...tabInput, found, pageCount }),
    [tabInput, found, pageCount],
  );
  const { tab, play } = view;
  const hasFooter = tab === "popular" && popularFooter !== null;
  // Keep the measured shows cell in About even while empty. Only the real
  // result decides whether About itself belongs in the tab bar.
  const items = useMemo((): readonly Item<S>[] => {
    if (tab === "about" && !tabInput.shows)
      return artistTabItems({ ...tabInput, found, pageCount, shows: true }).items;
    return hasFooter ? [...view.items, { type: "footer" }] : view.items;
  }, [tab, tabInput, found, pageCount, view.items, hasFooter]);
  // Songs key by id, a real duplicate by its occurrence, never by place.
  const songKeys = useMemo(() => occurrenceKeys(play, discoverTrackId), [play]);
  const itemKey = useCallback(
    (item: Item<S>): string => {
      switch (item.type) {
        case "section":
        case "countedSection":
          return `section-${item.label}`;
        case "covers":
          return `covers-${item.covers.map(cellKey).join("+")}`;
        case "song":
          return songKeys.get(item.song) ?? discoverTrackId(item.song);
        default:
          return item.type;
      }
    },
    [songKeys],
  );
  // Selection is over the open tab's items: its covers, its Your albums or its songs, in its order.
  const selectable = useMemo(() => selectableItems(items, yourAlbums), [items, yourAlbums]);
  // The albums over Find stay in sight, but Select All takes only the songs found.
  const shown = useMemo(
    () =>
      found === null
        ? selectable
        : selectableItems(
            items.filter(({ type }) => type === "song"),
            [],
          ),
    [selectable, items, found],
  );
  // Find or a kind pill hides checked items without unchecking them, and the actions still take them.
  const lookup = useKeptItems(selectable, mixedItemKey);
  const page = useListSelection({ items: shown, keyOf: mixedItemKey, target, lookup });
  const { end: endSelection } = page;
  const { query, clear: clearFind } = findInArtist;
  // Another tab (a tap on the bar, pinned or not, or a swipe) opens with Find empty and ends a
  // selection; chosen while the tabs are pinned, it opens at its top, right under them (Core's
  // `chooseArtistTab`).
  const changeTab = useCallback(
    (next: ArtistTab) => {
      const choice = chooseArtistTab({ tab, query }, next, {
        scroll: scroll.get(),
        barTop,
        headerHeight,
      });
      if (choice.endsSelection) endSelection();
      if (choice.visit.query === "") clearFind();
      if (choice.opening !== null)
        void list.current?.scrollToOffset({ offset: choice.opening, animated: false });
      setTab(choice.visit.tab);
    },
    [tab, query, endSelection, clearFind, scroll, barTop, headerHeight],
  );
  // How far into the tab the Find row starts, once its field was focused in this tab.
  const [findTop, setFindTop] = useState(0);
  const reducedMotion = useReducedMotion();
  // The keyboard would cover the field: its row goes right under the pinned tabs, where it stays
  // while it's typed in and cleared.
  const { onFocusChange } = findInArtist;
  const onFindFocus = useCallback(
    (focused: boolean) => {
      onFocusChange(focused);
      const under = list.current?.getState().positionByKey("find");
      if (!focused || songsOnly || under === undefined) return;
      const y = artistTabScroll({ barTop, headerHeight }, under);
      if (y === null) return;
      setFindTop(under);
      // Once the list is tall enough. Legend List's own scroll stops at the end of its rows.
      requestAnimationFrame(() => scrollRef.current?.scrollTo({ y, animated: !reducedMotion }));
    },
    [onFocusChange, songsOnly, barTop, headerHeight, scrollRef, reducedMotion],
  );
  const findField = useMemo(
    () => ({ ...findInArtist, onFocusChange: onFindFocus }),
    [findInArtist, onFindFocus],
  );
  // The tab shown changing by itself (the one chosen left the bar) empties Find too, before paint.
  const shownTab = useRef(tab);
  useLayoutEffect(() => {
    if (shownTab.current === tab) return;
    shownTab.current = tab;
    setFindTop(0);
    clearFind();
  }, [tab, clearFind]);
  // The Songs page has no covers to check, so there a drag-select's step leaves the slots, and with
  // them the list's extraData, as they are (#2488).
  const covers = songsOnly ? NO_COVERS_SELECTION : page;
  const albumSelection = useMemo(() => albumSelectionOf(covers), [covers]);
  const releaseSelection = useMemo(() => ytAlbumSelectionOf(covers), [covers]);
  const rowSelection = useMemo(() => songSelection(page, selectedSong<S>), [page]);
  const { selecting } = page;
  // Drag-select (A3) on the artist's Songs page, a song list with no spine: only the edges
  // scroll during a drag. The tabbed page keeps its scroll, for its covers and shelves.
  const dragSelect = useDragSelect({
    list,
    scroll: { scrollRef, scroll },
    data: items,
    ...dragRowsThrough(selectedSong<S>, mixedItemKey),
    selection: page,
    // Selecting never pulls Find in artist into view.
    scrollFloor: found === null && !findInArtist.pinned ? findInArtist.openingOffset : 0,
  });

  const source = useCallback(
    (item: Item<S>): SongListEntry | null => (item.type === "song" ? entry(item.song) : null),
    [entry],
  );
  const drawSlot = useCallback(
    ({ item }: { item: Item<S> }) => {
      const link = (destination: ArtistTab) => {
        const label =
          destination === "popular" && !known.popularKnown
            ? strings.library.songs
            : strings.library[destination];
        return (
          <TextButton
            label={label}
            accessibilityLabel={label}
            accessibilityRole="header"
            accessibilityHint={
              destination === "popular"
                ? strings.library.artistSongsHint
                : strings.library.artistSectionHint
            }
            onPress={destination === "popular" ? openArtistSongs : () => changeTab(destination)}
            tone="secondary"
          >
            {(color) => (
              <View className="flex-row items-center gap-1">
                <Text variant="title3" weight={500}>
                  {label}
                </Text>
                <IconChevronRight
                  color={color}
                  size={ICON.small.size}
                  strokeWidth={ICON.small.stroke}
                />
              </View>
            )}
          </TextButton>
        );
      };
      switch (item.type) {
        case "librarySummary":
          return (
            <View style={{ paddingVertical: CELL }}>
              {link("inLibrary")}
              <Text variant="footnote" tone="secondary">
                {artistCountLine(
                  { albums: yourAlbums.length, songs: known.inLibrary.rows.length },
                  strings,
                )}
              </Text>
            </View>
          );
        case "showMore":
          return (
            <TextButton
              label={strings.library.showMore}
              accessibilityLabel={strings.library.showMore}
              tone="primary"
              onPress={() => setPageCount((n) => n + 1)}
            >
              {(color) => (
                <View className="flex-row items-center gap-3">
                  <Hairline className="flex-1" />
                  <View
                    className="rounded-full bg-fill items-center justify-center"
                    style={{ width: CELL * 4, height: CELL * 4 }}
                  >
                    <IconChevronDown
                      size={ICON.small.size}
                      color={color}
                      strokeWidth={ICON.small.stroke}
                    />
                  </View>
                  <Hairline className="flex-1" />
                </View>
              )}
            </TextButton>
          );
        case "find":
          return (
            <>
              {tab === "popular" &&
                (songsOnly ? (
                  <Text variant="title3" weight={500} accessibilityRole="header" className="mt-3">
                    {known.popularKnown ? strings.library.popular : strings.library.songs}
                  </Text>
                ) : (
                  link("popular")
                ))}
              <View
                className="flex-row items-center"
                style={{ paddingTop: CELL * 2, paddingBottom: CELL, gap: CELL }}
              >
                <View className="flex-1">
                  <FindField find={findField} of="artist" />
                </View>
                {sortable && <SongSortButton kind="artist" />}
              </View>
            </>
          );
        case "noMatch":
          return <NoMatch of="artist" />;
        case "skeletons":
          return (
            <TrackSkeletons leading={rankedPopular && tab === "popular" ? "rankedCard" : "card"} />
          );
        case "about":
          return (
            <>
              {tab === "popular" && link("about")}
              <ArtistAbout about={item.about} heading={false} />
            </>
          );
        case "awards":
          return <ArtistAwards awards={item.awards} />;
        case "shows":
          return <ArtistShowsList shows={shows} />;
        case "stats":
          return stats ?? null;
        case "section":
          return <TitleHead label={strings.library[item.label]} />;
        case "countedSection":
          return (
            <TitleHead
              label={strings.library.countedHeading(strings.library[item.label], item.count)}
            />
          );
        case "releaseShelf":
        case "albums":
          return (
            <>
              {item.type === "releaseShelf" && <View className="mt-4">{link("discography")}</View>}
              <View style={{ height: shelfHeight }}>
                <CoverRow staged>
                  {(item.type === "albums" ? yourAlbums : item.covers).map((cell) => (
                    <ReleaseCell
                      key={cellKey(cell)}
                      cell={cell}
                      size={COVER_ROW_TILE}
                      selection={albumSelection}
                      releases={releaseSelection}
                      integrated={integrated}
                    />
                  ))}
                </CoverRow>
              </View>
            </>
          );
        case "similar":
          return (
            <SimilarArtistsRow artists={item.artists} height={similarRow} selecting={selecting} />
          );
        case "kinds":
          return (
            <ReleaseKindPills kinds={item.kinds} current={item.kind} onChange={setReleaseKind} />
          );
        case "covers":
          return (
            <ReleaseGridRow>
              {item.covers.map((cell) => (
                <ReleaseCell
                  key={cellKey(cell)}
                  cell={cell}
                  size={tile}
                  selection={albumSelection}
                  releases={releaseSelection}
                  integrated={integrated}
                  discography
                />
              ))}
            </ReleaseGridRow>
          );
        case "coverSkeletons":
          return <ReleaseGridSkeletons size={tile} />;
        case "footer":
          return popularFooter;
        case "song":
          return null;
      }
    },
    [
      findField,
      popularFooter,
      songsOnly,
      known,
      changeTab,
      sortable,
      rankedPopular,
      tab,
      shows,
      stats,
      strings,
      similarRow,
      selecting,
      tile,
      yourAlbums,
      albumSelection,
      releaseSelection,
      integrated,
      shelfHeight,
    ],
  );
  // A tab, a kind, more songs or what YouTube Music adds: what's new fades in, in its place. What
  // Find changes lands whole, in one commit.
  const { decorateRow: withArrival, moveRow } = useRowArrivals(items, itemKey, {
    scope: tab,
    arrives: found === null && !reading,
  });
  const decorateRow = useCallback(
    (row: ReactNode, item: Item<S>) => {
      const cell = withArrival(row, item);
      return arrival === undefined ? cell : <Animated.View style={arrival}>{cell}</Animated.View>;
    },
    [withArrival, arrival],
  );
  const renderSlot = useCallback(
    (slot: { item: Item<S> }) => decorateRow(drawSlot(slot), slot.item),
    [decorateRow, drawSlot],
  );
  // All a slot shows is in `renderSlot`, and all a song row shows but its state is in `source`.
  const listExtra = useMemo(() => ({ renderSlot, source }), [renderSlot, source]);
  // Headings, Your albums and Fans might also like have fixed heights; About's other parts follow
  // their text, so the list measures them.
  const slotSize = useCallback(
    (item: Item<S>): number | undefined =>
      item.type === "countedSection"
        ? titleHeadHeight(fontScale)
        : item.type === "section" || item.type === "similar" || item.type === "albums"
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
  const { rows: openingRows, release } = useFlightRows(
    usePageFlight(),
    heroPhoto(width).height + ARTIST_TAB_BAR,
    items.length,
    (index) => {
      const item = items[index]!;
      return item.type === "song"
        ? twoLineRowHeight(fontScale)
        : (slotSize(item) ?? LEAST_SLOT[item.type] ?? 0);
    },
  );

  return (
    <View className="flex-1">
      <ArtistTabSwipe enabled={!songsOnly} tabs={view.tabs} current={tab} onChange={changeTab}>
        <SongList
          {...listProps}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ref={list}
          className="flex-1"
          viewabilityConfig={tab === "about" && stats != null ? STATS_VISIBILITY : undefined}
          stagedRows
          openingRows={openingRows}
          onScrollBeginDrag={release}
          data={items}
          keyExtractor={itemKey}
          song={source}
          context={context}
          renderSlot={renderSlot}
          slotType={(item) => item.type}
          slotSize={slotSize}
          extraData={listExtra}
          itemLayoutAnimation={moveRow}
          decorateRow={decorateRow}
          selection={rowSelection}
          dragSelect={songsOnly ? dragSelect : undefined}
          onPlay={(item) => {
            if (item.type === "song") void playPage(play, item.index, context);
          }}
          {...mixedPageSongHandlers}
          contentContainerStyle={{
            paddingHorizontal: grid.margin,
            paddingBottom: bottomInset,
            // Room for any tab to open right under the pinned tabs, however short it is.
            minHeight: songsOnly
              ? undefined
              : artistTabsMinHeight({
                  barTop,
                  headerHeight,
                  viewportHeight: height,
                  under: findTop,
                }),
          }}
          initialScrollOffset={findInArtist.initialScrollOffset}
          ListHeaderComponent={
            head === null ? null : (
              <CompactTitleHead>
                {head(play)}
                <ArtistTabBar
                  tabs={view.tabs}
                  current={tab}
                  onChange={changeTab}
                  onLayout={(event) => {
                    const { y } = event.nativeEvent.layout;
                    setBarTop((was) => (Math.abs(was - y) < 1 ? was : y));
                  }}
                />
              </CompactTitleHead>
            )
          }
        />
      </ArtistTabSwipe>
      {barTop > 0 && (
        <PinnedArtistTabBar
          scroll={scroll}
          barTop={barTop}
          headerHeight={headerHeight}
          tabs={view.tabs}
          current={tab}
          onChange={changeTab}
        />
      )}
    </View>
  );
}
