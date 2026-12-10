import { useScreenContent } from "@/lib/screenTiming";

import {
  artistSongOrder,
  artistTabItems,
  inLibraryFilter,
  sortSongs,
  ytTrackId,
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
import {
  AlbumCardSkeleton,
  SKELETON_TILES,
  SkeletonGroup,
  TrackSkeletons,
} from "@/catalog/Skeletons";

import { useChromeInset } from "@/chrome/chrome";
import { CompactTitleHead, useCompactTitleList } from "@/components/CompactTitle";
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
import { ArtistShowsList, useArtistShows } from "@/library/ArtistShows";
import { ArtistHero, ArtistTabBar, FollowPill } from "@/library/ArtistTabs";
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

/** A cover on one of the page's album shelves: a Library album, or a release only YouTube Music has. */
type AlbumCell =
  | { readonly kind: "library"; readonly album: AlbumRow }
  | { readonly kind: "yt"; readonly album: YtArtistAlbum }
  /** Skeleton tiles where YouTube Music's releases will go, while it's asked. */
  | { readonly kind: "skeleton" };

const SKELETON_CELL: AlbumCell = { kind: "skeleton" };

/**
 * A row of the songs tab: the Library's song, or a song of the artist YouTube Music adds,
 * with its rank under Popular (`artistSongOrder`).
 */
type PageSong = RankedArtistSong<NativeYtSong, SongRow>;

type Similar = SimilarArtistLink<ArtistRow>;

/** An entry of the open tab's list (Core's `artistTabItems`). */
type Item = ArtistTabItem<PageSong, Similar, YtArtistAbout>;

/** An album shelf in the page's head: its heading and its covers. */
interface Shelf {
  readonly label: string;
  readonly covers: readonly AlbumCell[];
}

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

const itemKey = (item: Item): string => {
  switch (item.type) {
    case "section":
    case "countedSection":
      return `section-${item.label}`;
    case "albums":
    case "find":
    case "noMatch":
    case "skeletons":
    case "about":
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
 * What can be checked on the page, in page order: the albums (their shelf,
 * then Appears on), then the songs the open tab shows. Albums and songs check together.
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

/**
 * The page's album shelves, each left out with nothing in it: the Library's albums with
 * YouTube Music's releases it lacks after them (skeleton tiles while it's asked), Singles & EPs,
 * Appears on.
 */
const albumShelves = (
  detail: ArtistDetail,
  yt: YtAdditions,
  loading: boolean,
  labels: { albums: string; singlesAndEps: string; appearsOn: string },
): Shelf[] =>
  [
    {
      label: labels.albums,
      covers: [
        ...detail.albums.map(libraryCell),
        ...yt.albums.map((album): AlbumCell => ({ kind: "yt", album })),
        ...(loading ? [SKELETON_CELL] : []),
      ],
    },
    {
      label: labels.singlesAndEps,
      covers: yt.singles.map((album): AlbumCell => ({ kind: "yt", album })),
    },
    { label: labels.appearsOn, covers: detail.appearsOn.map(libraryCell) },
  ].filter((shelf) => shelf.covers.length > 0);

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
  const { strings } = useLocalisation();
  return (
    <View style={{ height }}>
      <CoverRow staged>
        {cells.map((cell) => {
          switch (cell.kind) {
            case "library": {
              const album = toAlbumSummary(cell.album);
              return (
                <LibraryAlbumCard
                  key={cellKey(cell)}
                  albumId={cell.album.id}
                  title={album.title}
                  artist={album.albumArtist}
                  artworkUri={album.artworkUri}
                  size={COVER_ROW_TILE}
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
              return (
                <YtReleaseCard
                  key={cellKey(cell)}
                  album={cell.album}
                  size={COVER_ROW_TILE}
                  selection={releases}
                />
              );
            case "skeleton":
              return (
                <SkeletonGroup key={cellKey(cell)} label={strings.library.loadingAlbums}>
                  <View className="flex-row" style={{ gap: grid.gutter }}>
                    {Array.from({ length: SKELETON_TILES }, (_, index) => (
                      <AlbumCardSkeleton key={index} size={COVER_ROW_TILE} />
                    ))}
                  </View>
                </SkeletonGroup>
              );
          }
        })}
      </CoverRow>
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

function ArtistContent({ shown, openedIntegrated }: { shown: Shown; openedIntegrated: boolean }) {
  const { strings } = useLocalisation();
  const loaded = shown.detail !== undefined;
  const detail = useMemo(() => shown.detail ?? unread(shown.artist), [shown.detail, shown.artist]);
  const list = useRef<LegendListRef>(null);
  const { fontScale } = useWindowDimensions();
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
  const shows = useArtistShows(detail.artist.name);
  // Each opening starts on Popular; the tab holds while the page stays on the stack.
  const [chosenTab, setTab] = useState<ArtistTab>("popular");
  const tabInput = useMemo(
    () => ({
      chosen: chosenTab,
      songs: orderedSongs,
      popularKnown: yt.popular !== null,
      settled: !ytLoading,
      about: kept.about,
      similar: kept.similar,
      shows: shows.length > 0,
      // Every Library artist has a Stats block, read once the page is.
      stats: true,
      inLibrary,
      libraryAlbums: detail.albums.length > 0,
    }),
    [chosenTab, orderedSongs, yt.popular, ytLoading, kept, shows.length, inLibrary, detail.albums],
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
  const tabSongs = useMemo(
    () => items.flatMap((item) => (item.type === "song" ? [item.song] : [])),
    [items],
  );
  // In Library's shelf: the artist's albums in the Library.
  const yourAlbums = useMemo(() => detail.albums.map(libraryCell), [detail.albums]);
  const shelves = useMemo(
    () => albumShelves(detail, additions, ytLoading, strings.library),
    [detail, additions, ytLoading, strings],
  );
  // Albums and the open tab's songs select together; the bar acts on them in page order.
  const selectable = useMemo(
    () => selectableItems(detail, tabSongs, additions),
    [detail, tabSongs, additions],
  );
  const page = useListSelection({ items: selectable, keyOf: mixedItemKey, target: mixedTarget });
  const albumSelection = useMemo(() => albumSelectionOf(page), [page]);
  const releaseSelection = useMemo(() => ytAlbumSelectionOf(page), [page]);
  const rowSelection = useMemo(() => songSelection(page, selectedSong), [page]);
  const { selecting } = page;
  // Selection is over the open tab's items: changing tabs ends it.
  const { end: endSelection } = page;
  const changeTab = useCallback(
    (next: ArtistTab) => {
      endSelection();
      setTab(next);
    },
    [endSelection],
  );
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
            <AlbumShelfRow
              cells={yourAlbums}
              selection={albumSelection}
              releases={releaseSelection}
              integrated={integrated}
              height={shelfHeight}
            />
          );
        case "similar":
          return (
            <SimilarArtistsRow artists={item.artists} height={similarRow} selecting={selecting} />
          );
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

  // The hero, the count line with Follow, Play and Shuffle (the open tab's list), the album
  // shelves, then the tabs.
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
      {shelves.map((shelf) => (
        <View key={shelf.label}>
          <TitleHead label={shelf.label} />
          <AlbumShelfRow
            cells={shelf.covers}
            selection={albumSelection}
            releases={releaseSelection}
            integrated={integrated}
            height={shelfHeight}
          />
        </View>
      ))}
      <ArtistTabBar tabs={view.tabs} current={tab} onChange={changeTab} />
    </>
  );

  return (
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
        if (item.type === "song") void playPage(view.play, item.index, context);
      }}
      {...mixedPageSongHandlers}
      contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      initialScrollOffset={findInArtist.initialScrollOffset}
      ListHeaderComponent={<CompactTitleHead>{head}</CompactTitleHead>}
      ListFooterComponent={
        tab !== "popular" || ytView === null || ytView.note === "loading" ? null : (
          <YtLookupFooter note={ytView.note === null ? null : ytArtistNote(ytView.note, strings)} />
        )
      }
    />
  );
}

/**
 * An artist (docs/spec.md › Artist page): their photo edge to edge with their name over its
 * foot, the count line with Follow, Play and Shuffle, their album shelves, then the tabs
 * (Core's `artistTabItems`). **Popular** (Songs with no Popular list) lists every song of the
 * artist in the sort chosen for artists, with Find in artist and the sort on one row at its top;
 * **In Library**, while the list mixes the Library's songs with streams, holds Your albums, then
 * Your songs (Core's `inLibraryFilter`) with Find and the sort; **About** holds the
 * description, Shows, Stats and Fans might also like. While YT Music is on and the page may go
 * online (`useYtOnlineAllowed`), the releases and every song YouTube Music
 * has of theirs that the Library lacks join the albums and songs by themselves, and Play,
 * Shuffle and taps play the mixed list; otherwise the page shows the Library alone. Opened from
 * a list that knows the artist, the head is there on the first frame and the rest follows once
 * read. The artist's Songs screen route opens this page too, on Popular.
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
