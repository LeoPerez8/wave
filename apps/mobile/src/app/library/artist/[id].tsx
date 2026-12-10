import { useScreenContent } from "@/lib/screenTiming";

import {
  artistSongOrder,
  artistTabItems,
  artistTabOpening,
  artistTabsMinHeight,
  inLibraryFilter,
  sortSongs,
  wikidataAwards,
  ytTrackId,
  type ArtistReleaseKind,
  type ArtistReleases,
  type ArtistTab,
  type ArtistTabItem,
  type RankedArtistSong,
  type SimilarArtistLink,
  type YtArtistAbout,
  type YtArtistAlbum,
} from "@wave/core";
import type { LegendListRef } from "@legendapp/list/react-native";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { TitleHead, titleHeadHeight } from "@/catalog/TitleHead";
import { COVER_ROW_TILE, CoverRow } from "@/catalog/CoverRow";
import { CELL, grid } from "@/catalog/grid";
import { TrackSkeletons } from "@/catalog/Skeletons";

import { useChromeInset } from "@/chrome/chrome";
import { CompactTitleHead, useCompactTitleList } from "@/components/CompactTitle";
import { useOverlayHeaderHeight } from "@/components/ScreenHeader";
import { useListScroll } from "@/lib/useListScroll";
import { perfMark } from "@/perf/perf";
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
import { ArtistAwards } from "@/library/ArtistAwards";
import { ArtistShowsList, useArtistShows } from "@/library/ArtistShows";
import {
  ArtistHero,
  ArtistTabBar,
  FollowPill,
  PinnedArtistTabBar,
  ReleaseGridRow,
  ReleaseGridSkeletons,
  ReleaseKindPills,
  releaseTile,
} from "@/library/ArtistTabs";
import { ArtistTabSwipe } from "@/library/ArtistTabSwipe";
import { DetailFrame } from "@/library/DetailFrame";
import { entryText, FindField, NoMatch, useFindInLegendList } from "@/library/FindInPlaylist";
import { useFavoriteWithoutFileVideos } from "@/library/favorites";

import { useArtist } from "@/library/hooks";
import { LibraryAlbumCard } from "@/library/LibraryAlbumCard";
import type { AlbumRow, ArtistDetail, ArtistRow, SongRow } from "@wave/client";
import { openAlbum, parseId, useKnownRow, useOpenedIntegrated } from "@/library/routes";
import { SEE_MORE_ROW } from "@/library/SeeMoreRow";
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
import { useArtistKeptPage } from "@/ytmusic/artistKeptPage";
import { useArtistSongsFinder, useYtArtistSection } from "@/ytmusic/artistSection";
import { useHeldSongs, useSongsInPlace } from "@/ytmusic/songsInPlace";
import { ytArtistNote, YtReleaseCard } from "@/ytmusic/YtArtistSection";
import { YtLookupFooter } from "@/ytmusic/YtLookupFooter";

/**
 * A cover in Discography's grid: a Library album, or a release only YouTube Music has, with
 * the year Core orders them by.
 */
type AlbumCell = { readonly year: number | null } & (
  | { readonly kind: "library"; readonly album: AlbumRow }
  | { readonly kind: "yt"; readonly album: YtArtistAlbum }
);

/**
 * A row of the songs tab: the Library's song, or a song of the artist YouTube Music adds,
 * with its rank under Popular (`artistSongOrder`).
 */
type PageSong = RankedArtistSong<NativeYtSong, SongRow>;

type Similar = SimilarArtistLink<ArtistRow>;

/** An entry of the open tab's list (Core's `artistTabItems`). */
type Item = ArtistTabItem<PageSong, Similar, YtArtistAbout, AlbumCell>;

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

/** What YouTube Music adds to the page once asked: the artist's releases and songs the Library lacks. */
interface YtAdditions {
  readonly albums: readonly YtArtistAlbum[];
  readonly singles: readonly YtArtistAlbum[];
  readonly songs: readonly NativeYtSong[];
}

const NO_ADDITIONS: YtAdditions = { albums: [], singles: [], songs: [] };

const libraryCell = (album: AlbumRow): AlbumCell => ({ kind: "library", album, year: album.year });

const ytCell = (album: YtArtistAlbum): AlbumCell => ({ kind: "yt", album, year: album.year });

const cellKey = (cell: AlbumCell): string =>
  cell.kind === "library" ? `album-${cell.album.id}` : `yt-${cell.album.browseId}`;

const cellItem = (cell: AlbumCell): MixedItem =>
  cell.kind === "library" ? albumItem(cell.album) : ytAlbumItem(cell.album);

const itemKey = (item: Item): string => {
  switch (item.type) {
    case "section":
    case "countedSection":
      return `section-${item.label}`;
    case "covers":
      return `covers-${item.covers.map(cellKey).join("+")}`;
    case "find":
    case "noMatch":
    case "skeletons":
    case "albums":
    case "kinds":
    case "coverSkeletons":
    case "about":
    case "awards":
    case "shows":
    case "stats":
    case "similar":
      return item.type;
    case "song":
      return item.song.source === "library"
        ? String(item.song.track.id)
        : ytTrackId(item.song.song.videoId);
  }
};

/**
 * What can be checked in the open tab, in its order: Discography's covers, or the tab's songs
 * after In Library's Your albums ([albums], the Library's albums of the artist).
 */
const selectableItems = (items: readonly Item[], albums: readonly AlbumRow[]): MixedItem[] =>
  items.flatMap((item) => {
    switch (item.type) {
      case "covers":
        return item.covers.map(cellItem);
      case "albums":
        return albums.map(albumItem);
      case "song":
        return [songItem(item.song)];
      default:
        return [];
    }
  });

const songItem = (row: PageSong): MixedItem =>
  row.source === "library" ? trackItem(row.track) : ytTrackItem(row.song);

/**
 * A cover of Discography's grid at [size]: a Library album (tap opens it, long-press its menu,
 * selectable) or a release only YouTube Music has, which opens its YouTube Music album.
 */
function ReleaseCell({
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
  /** Whether the page is an integrated view: the albums open integrated. */
  integrated: boolean;
}) {
  if (cell.kind === "yt")
    return <YtReleaseCard album={cell.album} size={size} selection={releases} />;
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

function ArtistContent({ shown, openedIntegrated }: { shown: Shown; openedIntegrated: boolean }) {
  const { strings, language } = useLocalisation();
  const loaded = shown.detail !== undefined;
  const detail = useMemo(() => shown.detail ?? unread(shown.artist), [shown.detail, shown.artist]);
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
  // Popular's songs in the sort chosen for artists (Popular first and the default).
  // `artistSongOrder` below ranks them by YouTube Music's list once it's known.
  const sort = useSongSort("artist");
  const songs = useMemo(() => sortSongs(detail.songs, sort), [detail.songs, sort]);
  // Under Popular with the list known: the songs carry their ranks.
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
  // The In Library tab's songs: the Library's among them, a favorite without a file included, so
  // a song starred, unstarred or downloaded joins or leaves the tab.
  const favoriteVideos = useFavoriteWithoutFileVideos();
  const inLibrary = useMemo(
    () => inLibraryFilter(orderedSongs, favoriteVideos, true),
    [orderedSongs, favoriteVideos],
  );
  // Fans might also like and About, from the artist's YouTube Music page: looked up once the
  // page is read and the screen has settled, never before the songs and albums.
  const kept = useArtistKeptPage(detail.artist.name, loaded, yt);
  // About's Awards, in the app's language (Core's `wikidataAwards`).
  const awards = useMemo(() => wikidataAwards(kept.awards, language), [kept.awards, language]);
  const shows = useArtistShows(detail.artist.name);
  // Each opening starts on Popular; the tab holds while the page stays on the stack.
  const [chosenTab, setTab] = useState<ArtistTab>("popular");
  // Discography opens on All, and keeps the kind chosen for the visit.
  const [releaseKind, setReleaseKind] = useState<ArtistReleaseKind>("all");
  // The artist's releases by kind: the Library's albums with YouTube Music's it lacks after them,
  // its Singles & EPs the Library lacks, and the Library's albums the artist appears on.
  const releases = useMemo(
    (): ArtistReleases<AlbumCell> => ({
      albums: [...detail.albums.map(libraryCell), ...additions.albums.map(ytCell)],
      singles: additions.singles.map(ytCell),
      appearsOn: detail.appearsOn.map(libraryCell),
    }),
    [detail.albums, detail.appearsOn, additions],
  );
  const tabInput = useMemo(
    () => ({
      chosen: chosenTab,
      songs: orderedSongs,
      popularKnown: yt.popular !== null,
      settled: !ytLoading,
      about: kept.about,
      awards,
      similar: kept.similar,
      shows: shows.length > 0,
      // Every Library artist has a Stats block, read once the page is.
      stats: true,
      inLibrary,
      libraryAlbums: detail.albums.length > 0,
      releases,
      releaseKind,
    }),
    [
      chosenTab,
      orderedSongs,
      yt.popular,
      ytLoading,
      kept,
      awards,
      shows.length,
      inLibrary,
      detail.albums,
      releases,
      releaseKind,
    ],
  );
  // The open tab's songs, which Find searches: what it plays (Core's `artistTabItems`).
  const tabPlay = useMemo(() => artistTabItems({ ...tabInput, found: null }).play, [tabInput]);
  // Find in artist narrows the songs tab, its field in the tab under the tabs, never pinned.
  const findInArtist = useFindInLegendList(list, tabPlay, entryText, true, true);
  const { found } = findInArtist;
  const { scroll, listProps } = useListScroll(findInArtist.initialOffset);
  // The head stays while Find narrows: the list opens at its top, and the name is the title.
  useCompactTitleList({ list, find: null, scroll });
  const view = useMemo(() => artistTabItems({ ...tabInput, found }), [tabInput, found]);
  const { items, tab } = view;
  // In Library's shelf: the artist's albums in the Library.
  const yourAlbums = useMemo(() => detail.albums.map(libraryCell), [detail.albums]);
  // Selection is over the open tab's items: its covers, its Your albums or its songs, in its order.
  const selectable = useMemo(() => selectableItems(items, detail.albums), [items, detail.albums]);
  const page = useListSelection({ items: selectable, keyOf: mixedItemKey, target: mixedTarget });
  const { end: endSelection } = page;
  // Changing tabs ends a selection: what it held isn't on screen anymore. A tab chosen while the
  // tabs are pinned opens at its top, right under them.
  const changeTab = useCallback(
    (next: ArtistTab) => {
      endSelection();
      const opening = artistTabOpening({ scroll: scroll.get(), barTop, headerHeight });
      if (opening !== null) void list.current?.scrollToOffset({ offset: opening, animated: false });
      setTab(next);
    },
    [endSelection, scroll, barTop, headerHeight],
  );
  const albumSelection = useMemo(() => albumSelectionOf(page), [page]);
  const releaseSelection = useMemo(() => ytAlbumSelectionOf(page), [page]);
  const rowSelection = useMemo(() => songSelection(page, selectedSong), [page]);
  const { selecting } = page;
  const context = useMemo(
    () => ({ kind: "artist", id: String(detail.artist.id) }) as const,
    [detail.artist.id],
  );
  // The push's response in the release runner's push-artist scenario: the read page on screen.
  useEffect(() => {
    if (!loaded) return;
    const frame = requestAnimationFrame(() => perfMark("artist.page", "songs"));
    return () => cancelAnimationFrame(frame);
  }, [loaded]);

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
      switch (item.type) {
        case "find":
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
        case "noMatch":
          return <NoMatch of="artist" />;
        case "skeletons":
          return <TrackSkeletons leading="card" />;
        case "about":
          return <ArtistAbout about={item.about} heading={false} />;
        case "awards":
          return <ArtistAwards awards={item.awards} />;
        case "shows":
          return <ArtistShowsList shows={shows} />;
        case "stats":
          return loaded ? (
            <ArtistStatsBlock artistId={detail.artist.id} songs={detail.songs} />
          ) : null;
        case "section":
          return <TitleHead label={strings.library[item.label]} />;
        case "countedSection":
          return (
            <TitleHead
              label={strings.library.countedHeading(strings.library[item.label], item.count)}
            />
          );
        case "albums":
          return (
            <View style={{ height: shelfHeight }}>
              <CoverRow staged>
                {yourAlbums.map((cell) => (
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
                />
              ))}
            </ReleaseGridRow>
          );
        case "coverSkeletons":
          return <ReleaseGridSkeletons size={tile} />;
        case "song":
          return null;
      }
    },
    [
      findInArtist,
      shows,
      loaded,
      detail.artist.id,
      detail.songs,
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
  // Headings, Your albums and Fans might also like have fixed heights; About's other parts follow
  // their text, so the list measures them.
  const slotSize = useCallback(
    (item: Item): number | undefined =>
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

  // With Online and an answer found, the counts take in what YouTube Music adds to the page.
  const local = {
    albums: detail.artist.albumCount,
    songs: loaded ? songs.length : detail.artist.trackCount,
  };
  const counts = loaded ? yt.counts(local) : local;
  const line = [
    counts.albums > 0 ? strings.library.albumCount(counts.albums) : null,
    songCount(counts.songs, strings),
  ]
    .filter((part) => part !== null)
    .join(" · ");

  // The hero, the count line with Follow, Play and Shuffle (the open tab's list), then the tabs.
  const head = (
    <>
      <ArtistHero artist={detail.artist} />
      <View style={{ paddingTop: CELL * 2 }}>
        <ListIntro
          line={line}
          songs={loaded ? songs : undefined}
          mixed={loaded ? view.play : undefined}
          context={context}
          sortControl={<FollowPill artist={detail.artist} />}
        />
      </View>
      <ArtistTabBar
        tabs={view.tabs}
        current={tab}
        onChange={changeTab}
        onLayout={(event) => {
          const { y } = event.nativeEvent.layout;
          setBarTop((was) => (Math.abs(was - y) < 1 ? was : y));
        }}
      />
    </>
  );

  return (
    <View className="flex-1">
      <ArtistTabSwipe tabs={view.tabs} current={tab} onChange={changeTab}>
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
            tile,
            shelfHeight,
            similarRow,
            selecting,
          }}
          selection={rowSelection}
          onPlay={(item) => {
            if (item.type === "song") void playPage(view.play, item.index, context);
          }}
          {...mixedPageSongHandlers}
          contentContainerStyle={{
            paddingHorizontal: grid.margin,
            paddingBottom: bottomInset,
            // Room for any tab to open right under the pinned tabs, however short it is.
            minHeight: artistTabsMinHeight({ barTop, headerHeight, viewportHeight: height }),
          }}
          initialScrollOffset={findInArtist.initialScrollOffset}
          ListHeaderComponent={<CompactTitleHead>{head}</CompactTitleHead>}
          ListFooterComponent={
            tab !== "popular" || ytView === null || ytView.note === "loading" ? null : (
              <YtLookupFooter
                note={ytView.note === null ? null : ytArtistNote(ytView.note, strings)}
              />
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

/**
 * An artist (docs/spec.md › Artist page): their photo edge to edge with their name over its
 * foot, the count line with Follow, Play and Shuffle, then the tabs (Core's `artistTabItems`).
 * **Popular** (Songs with no Popular list) lists every song of the artist in the sort chosen for
 * artists, with Find in artist and the sort on one row at its top; **Discography** their
 * releases newest first, two covers to a row under pills for their kinds; **In Library**, while
 * the list mixes the Library's songs with streams, holds Your albums, then Your songs (Core's
 * `inLibraryFilter`) with Find and the sort; **About** holds the description, Shows, Stats and
 * Fans might also like. While YT Music is on and the page may go online
 * (`useYtOnlineAllowed`), the releases and every song YouTube Music
 * has of theirs that the Library lacks join the albums and songs by themselves, and Play,
 * Shuffle and taps play the mixed list; otherwise the page shows the Library alone. Opened from
 * a list that knows the artist, the head is there on the first frame and the rest follows once
 * read. The artist's Songs screen route opens this page too, on Popular. Scrolled past, the tabs
 * pin under Back, and a sideways swipe across the content changes tabs (`ArtistTabSwipe`).
 */
export default function ArtistScreen() {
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
      overlayHeader
      cover={({ artist }) => artist.artworkPath}
    >
      {(artist) => <ArtistContent shown={artist} openedIntegrated={openedIntegrated} />}
    </DetailFrame>
  );
}
