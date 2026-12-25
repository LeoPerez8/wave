import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useLegendListRef } from "@/lib/legendListRef";
import { useListScroll } from "@/lib/useListScroll";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import { heldAnimatedListScroll } from "@/motion/HeldScrollLock";
import * as Effect from "effect/Effect";
import { LibraryStore } from "./LibraryStore";
import { libraryQuery, useLibraryQuery, useLibraryQueryState } from "./sharedQueries";
import { LineWithActions, ONE_LINE_ACTION_ROOM } from "@/catalog/PlayShuffle";
import { useBrowseSort } from "./browseSort";
import { BrowseSortButton } from "./SongSortButton";
import { LibraryReadFeedback } from "./LibraryReadFeedback";
import { useTabScrollToTop } from "@/lib/useTabScrollToTop";
import IconStack2 from "@tabler/icons-react-native/IconStack2";
import {
  albumFindText,
  albumSpineEntries,
  artistFindText,
  browseSortHasSpine,
  genreFindText,
  favoriteOwners,
  genreBarShare,
  largestGenre,
  narrowToFavorites,
  sortAlbums,
  sortNames,
  type AlbumsLastPlayed,
  type FindableListKind,
  type PlaylistFindText,
} from "@wave/core";
import { useCallback, useMemo, type ReactElement, type ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import { AlphabetSpine } from "@/catalog/AlphabetSpine";
import { ArtistCardRow } from "@/catalog/cards/ArtistCard";
import { CatalogLine } from "@/catalog/CatalogLine";
import { GenreBarRow, genreRowHeight } from "@/catalog/GenreBarRow";
import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import { EmptyState } from "@/components/EmptyState";
import { FilterPill } from "@/components/FilterPill";
import { Text } from "@/components/Text";
import { ScanProgressBanner } from "@/components/ScanProgressBanner";
import { openArtistActions, openGenreActions } from "@/playback/ActionsMenu";
import type { ActionItems } from "@/playback/actionTargets";
import { selectableRow } from "@/selection/selectableRow";
import { useKeptItems } from "@/selection/useKeptItems";
import { useListSelection, type ListSelection } from "@/selection/useListSelection";

import {
  albumCardRowHeight,
  albumPairs,
  AlbumPair,
  useAlbumSelection,
  useAlbumTileSize,
} from "./AlbumGrid";
import { useFavoritesFilter, type FavoritesFilter } from "./favoritesFilter";
import { FindFrame, FindHead, useFindInLegendList, type FindInList } from "./FindInPlaylist";
import {
  useAlbums,
  useArtists,
  useFavoriteEntries,
  useGenres,
  useLoadedAlbums,
  useScanStatus,
} from "./hooks";
import type { AlbumRow, ArtistRow, GenreRow } from "@wave/client";
import { openArtist, openGenre } from "./routes";
import { SpineHead, SpineRow } from "./SpineHead";
import { useSpine, useSpineEntries, type Spine } from "./useSpine";

/** A list's count line, with its count column's head at the end when it has one ([column]). */
function ListHead({
  line,
  column,
  sortControl,
}: {
  line: string;
  column?: string | undefined;
  sortControl?: ReactNode;
}) {
  return (
    <View style={{ paddingBottom: CELL }}>
      <ScanProgressBanner />
      <LineWithActions actions={sortControl}>
        {column === undefined ? (
          <CatalogLine>{line}</CatalogLine>
        ) : (
          <View className="flex-row justify-between" style={{ gap: CELL * 1.5 }}>
            <View className="flex-1">
              <CatalogLine>{line}</CatalogLine>
            </View>
            <CatalogLine>{column}</CatalogLine>
          </View>
        )}
      </LineWithActions>
    </View>
  );
}

/**
 * A list's Favorites pill and what it leaves: [owners] are the ids with a
 * favorite song (null while the pill is off or the favorites are read, when
 * the whole list shows), [unfilteredCount] how many the list holds without
 * it, and [empty] the line under the head when it leaves nothing.
 */
interface FavoritesNarrowing {
  readonly pill: FavoritesFilter;
  readonly owners: ReadonlySet<number> | null;
  readonly unfilteredCount: number;
  readonly empty: string;
}

/**
 * The albums and artists with a favorite song in the Library (Core's
 * `favoriteOwners`), read only while [on]; null until the favorites and
 * [albums] are read. Re-read when a star or a song changes, so the list
 * follows the stars.
 */
function useFavoriteOwners(on: boolean, albums: readonly AlbumRow[] | null) {
  const favorites = useFavoriteEntries(on);
  return useMemo(
    () =>
      on && favorites !== undefined && albums !== null ? favoriteOwners(favorites, albums) : null,
    [on, favorites, albums],
  );
}

/** The Favorites pill, after the Find field on its row. */
function FavoritesPill({ pill }: { pill: FavoritesFilter }) {
  const { strings } = useLocalisation();
  return (
    <FilterPill label={strings.library.favoritesFilter} selected={pill.on} onPress={pill.toggle} />
  );
}

/** The pill as the Find field's aside, when the list has one. */
const pillAside = (favorites: FavoritesNarrowing | undefined): ReactNode =>
  favorites === undefined ? undefined : <FavoritesPill pill={favorites.pill} />;

/** The count line, then [favorites.empty] under it when the pill leaves nothing. */
function CountHead({
  line,
  column,
  sortControl,
  shown,
  favorites,
}: {
  line: string;
  column?: string | undefined;
  sortControl?: ReactNode;
  shown: number;
  favorites: FavoritesNarrowing | undefined;
}) {
  const count = <ListHead line={line} column={column} sortControl={sortControl} />;
  if (favorites === undefined || favorites.owners === null || shown > 0) return count;
  return (
    <>
      {count}
      <View style={{ paddingTop: CELL * 3 }}>
        <Text variant="subheadline" tone="secondary">
          {favorites.empty}
        </Text>
      </View>
    </>
  );
}

/**
 * A list's head: [head] under the Find field ([of]) with the pill beside it, or alone, at full
 * width beside the [spine] (`SpineHead`).
 */
function ListTop({
  find,
  of,
  spine,
  favorites,
  head,
}: {
  find: FindInList;
  of: FindableListKind | undefined;
  spine: Spine;
  favorites: FavoritesNarrowing | undefined;
  head: ReactElement;
}) {
  return (
    <SpineHead spine={spine}>
      {of === undefined ? (
        head
      ) : (
        <FindHead find={find} header={head} of={of} aside={pillAside(favorites)} />
      )}
    </SpineHead>
  );
}

/** Shown while a list has nothing: the scan may still be finding it. */
function NothingYet({ message }: { message: string }) {
  const scanStatus = useScanStatus();
  const { strings } = useLocalisation();
  return (
    <View style={{ paddingHorizontal: grid.margin }}>
      <ScanProgressBanner />
      <EmptyState
        icon={IconStack2}
        title={
          scanStatus === "scanning"
            ? strings.library.lookingForMusic
            : strings.library.nothingHereYet
        }
        message={message}
      />
    </View>
  );
}

type NameListProps<A> = {
  items: readonly A[];
  noun: "artist" | "genre";
  empty: string;
  sortKey: (item: A) => string;
  keyOf: (item: A) => string;
  /** What the selection bar acts on: the checked items, in list order. */
  target: (selected: readonly A[]) => ActionItems;
  /**
   * A row; [selection] tells it whether the list is selecting and what's checked, and
   * [rowInset] how far in from the page margin the row ends beside the A–Z spine.
   */
  renderRow: (item: A, selection: ListSelection<A>, rowInset: number) => ReactElement;
  /**
   * Find in Artists or Genres ([of]): what finds each item ([by]). Its field
   * waits above the head until the list is pulled down, and narrows the list
   * as you type.
   */
  findIn?: { readonly of: FindableListKind; readonly by: (item: A) => PlaylistFindText | null };
  /** The Favorites pill beside the Find field; [items] are what it leaves. */
  favorites?: FavoritesNarrowing;
  /** Every row's height; a two-line row's (`twoLineRowHeight`) unless the rows say otherwise. */
  rowHeight?: number;
  /** The head of the rows' count column, at the end of the count line (Genres' "Songs"). */
  column?: string;
  /** The sort button at the end of the count line, after [column]. */
  sortControl?: ReactNode;
  /** Whether the list's order is by name, so it has an A–Z spine. */
  alphabetical?: boolean;
};

const unfindable = (): null => null;
const NO_SORT_KEYS: readonly string[] = [];

/** A virtualised, selectable list of names (artists, genres) with the A–Z spine. */
function NameList<A>({
  items,
  noun,
  empty,
  sortKey,
  keyOf,
  target,
  renderRow,
  findIn,
  favorites,
  rowHeight: ownHeight,
  column,
  sortControl,
  alphabetical = true,
}: NameListProps<A>) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const rowHeight = ownHeight ?? twoLineRowHeight(fontScale);
  const list = useLegendListRef();
  useTabScrollToTop(list);
  const bottomInset = useChromeInset();
  const sortKeys = useMemo(
    () => (alphabetical ? items.map(sortKey) : NO_SORT_KEYS),
    [items, sortKey, alphabetical],
  );
  const spine = useSpine(sortKeys, list);
  // The Favorites pill hides checked items without unchecking them; the actions still take them.
  const lookup = useKeptItems(items, keyOf);
  const selection = useListSelection({ items, keyOf, target, lookup });
  // Legend List draws a mounted row again only when its item or this changes, and a genre's row
  // takes its height, which follows the text, from `renderRow` (#2755).
  const rowState = useMemo(() => ({ selection, fontScale }), [selection, fontScale]);
  const findable = findIn !== undefined;
  const find = useFindInLegendList(list, items, findIn?.by ?? unfindable, findable);
  const { legendProps } = useListScroll(find.initialOffset, true);
  const inset = find.found === null ? spine.rowInset : 0;
  const renderItem = useCallback(
    ({ item }: { item: A }) => (
      <SpineRow inset={inset}>{renderRow(item, selection, inset)}</SpineRow>
    ),
    [renderRow, selection, inset],
  );

  if ((favorites?.unfilteredCount ?? items.length) === 0) return <NothingYet message={empty} />;
  const head = (
    <CountHead
      line={strings.library.kindCounts[noun](items.length)}
      column={column}
      sortControl={sortControl}
      shown={items.length}
      favorites={favorites}
    />
  );
  return (
    <FindFrame find={find} of={findIn?.of} aside={pillAside(favorites)}>
      <AnimatedLegendList
        {...legendProps}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderScrollComponent={heldAnimatedListScroll}
        ref={list}
        className="flex-1"
        data={find.shown}
        keyExtractor={keyOf}
        renderItem={renderItem}
        extraData={rowState}
        estimatedItemSize={rowHeight}
        getFixedItemSize={() => rowHeight}
        recycleItems
        contentContainerStyle={{
          paddingLeft: grid.margin,
          paddingRight: grid.margin,
          paddingBottom: bottomInset,
          minHeight: findable ? find.minHeight : undefined,
        }}
        initialScrollOffset={findable ? find.initialScrollOffset : undefined}
        ListHeaderComponent={
          <ListTop find={find} of={findIn?.of} spine={spine} favorites={favorites} head={head} />
        }
      />
      {spine.show && find.found === null && (
        <AlphabetSpine
          entries={spine.entries}
          onJump={spine.onJump}
          topRow={spine.topRow}
          headHeight={spine.headHeight}
        />
      )}
    </FindFrame>
  );
}

const artistSort = (artist: ArtistRow) => artist.sort;
const artistKey = (artist: ArtistRow) => String(artist.id);
const findArtists = {
  of: "artists",
  by: (artist: ArtistRow): PlaylistFindText => artistFindText(artist.name),
} as const;
const artistsOf = (artists: readonly ArtistRow[]): ActionItems => ({
  kind: "artist",
  items: artists,
});
const renderArtist = (artist: ArtistRow, selection: ListSelection<ArtistRow>) => (
  <ArtistCardRow
    name={artist.name}
    artist={artist}
    {...selectableRow(
      artist,
      selection,
      () => openArtist(artist.id, artist),
      (options) => openArtistActions(artist, options),
    )}
  />
);

/**
 * Library › Artists: track and album artists, sorted ignoring The/A/An and accents, or with the
 * most songs first (#2659).
 */
export function ArtistsList({ empty }: { empty: string }) {
  const { strings } = useLocalisation();
  const all = useArtists();
  const pill = useFavoritesFilter("artists");
  const owners = useFavoriteOwners(pill.on, useLoadedAlbums(pill.on));
  const favorites = useMemo<FavoritesNarrowing>(
    () => ({
      pill,
      owners: owners?.artistIds ?? null,
      unfilteredCount: all.length,
      empty: strings.library.noFavoriteArtists,
    }),
    [pill, owners, all.length, strings],
  );
  const sort = useBrowseSort("artists");
  const sorted = useMemo(() => sortNames(all, sort), [all, sort]);
  const artists = useMemo(
    () => narrowToFavorites(sorted, favorites.owners),
    [sorted, favorites.owners],
  );
  const read = useLibraryQueryState("artists");
  useScreenContent(read === "ready");
  if (read !== "ready")
    return (
      <LibraryReadFeedback queryKey="artists" state={read} list="artists" shape="artists" scan />
    );
  return (
    <NameList
      items={artists}
      favorites={favorites}
      noun="artist"
      empty={empty}
      sortKey={artistSort}
      keyOf={artistKey}
      target={artistsOf}
      renderRow={renderArtist}
      findIn={findArtists}
      sortControl={<BrowseSortButton list="artists" />}
      alphabetical={browseSortHasSpine(sort)}
    />
  );
}

const genreSort = (genre: GenreRow) => genre.sort;
const genreKey = (genre: GenreRow) => String(genre.id);
const findGenres = {
  of: "genres",
  by: (genre: GenreRow): PlaylistFindText => genreFindText(genre.name),
} as const;
const genresOf = (genres: readonly GenreRow[]): ActionItems => ({ kind: "genre", items: genres });

/**
 * Library › Genres: each genre with its song count under a "Songs" column and
 * a bar as long as it is relative to the Library's largest genre. The scale is
 * read from every genre once per Library change, so Find narrowing the list
 * keeps it.
 */
export function GenresList({ empty }: { empty: string }) {
  const { strings } = useLocalisation();
  const all = useGenres();
  const sort = useBrowseSort("genres");
  const genres = useMemo(() => sortNames(all, sort), [all, sort]);
  const largest = useMemo(() => largestGenre(all), [all]);
  const { fontScale } = useWindowDimensions();
  const rowHeight = genreRowHeight(fontScale);
  const renderGenre = useCallback(
    (genre: GenreRow, selection: ListSelection<GenreRow>, rowInset: number) => (
      <GenreBarRow
        name={genre.name}
        trackCount={genre.trackCount}
        share={genreBarShare(genre.trackCount, largest)}
        height={rowHeight}
        // The count sits under the column head, which ends before the sort button; the row
        // itself may already end that far in beside the spine.
        countInset={ONE_LINE_ACTION_ROOM - rowInset}
        {...selectableRow(
          genre,
          selection,
          () => openGenre(genre.id, genre),
          (options) => openGenreActions(genre, options),
        )}
      />
    ),
    [largest, rowHeight],
  );
  const read = useLibraryQueryState("genres");
  useScreenContent(read === "ready");
  if (read !== "ready")
    return <LibraryReadFeedback queryKey="genres" state={read} list="genres" shape="genres" scan />;
  return (
    <NameList
      items={genres}
      noun="genre"
      empty={empty}
      sortKey={genreSort}
      keyOf={genreKey}
      target={genresOf}
      renderRow={renderGenre}
      findIn={findGenres}
      rowHeight={rowHeight}
      column={strings.library.genreSongsColumn}
      sortControl={<BrowseSortButton list="genres" />}
      alphabetical={browseSortHasSpine(sort)}
    />
  );
}

const findAlbum = (album: AlbumRow): PlaylistFindText =>
  albumFindText(album.title, album.albumArtist);
const pairKey = (pair: readonly AlbumRow[]): string => pair.map((album) => album.id).join("-");
const pairRow = (index: number): number => Math.floor(index / 2);

/** When any song of each album last played; empty until read, or while not [active]. */
const useAlbumsLastPlayed = (active: boolean): AlbumsLastPlayed | undefined =>
  useLibraryQuery(active ? albumsLastPlayedQuery : null, undefined);

const albumsLastPlayedQuery = libraryQuery(
  "albumsLastPlayed",
  { tracks: true, plays: true },
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const { byTrack } = yield* store.favoritePlays;
    const latest = new Map<number, number>();
    for (const { id, albumId } of yield* store.listSongs) {
      const at = byTrack.get(id);
      if (at !== undefined && at > (latest.get(albumId) ?? 0)) latest.set(albumId, at);
    }
    return latest;
  }),
);

/**
 * Library › Albums: a two-column artwork grid by title, artist, year or date added (#2659), with
 * its spine of letters, or of years or months (#2660).
 * Find in Albums waits above the head until the grid is pulled down, and
 * narrows it by title and album artist as you type; the Favorites pill
 * beside it leaves the albums with a favorite song.
 */
export function AlbumsList({ empty }: { empty: string }) {
  const { strings } = useLocalisation();
  const all = useAlbums();
  const pill = useFavoritesFilter("albums");
  const owners = useFavoriteOwners(pill.on, all);
  const favorites = useMemo<FavoritesNarrowing>(
    () => ({
      pill,
      owners: owners?.albumIds ?? null,
      unfilteredCount: all.length,
      empty: strings.library.noFavoriteAlbums,
    }),
    [pill, owners, all.length, strings],
  );
  const sort = useBrowseSort("albums");
  const lastPlayed = useAlbumsLastPlayed(sort.key === "lastPlayed");
  const sorted = useMemo(() => sortAlbums(all, sort, lastPlayed), [all, sort, lastPlayed]);
  const albums = useMemo(
    () => narrowToFavorites(sorted, favorites.owners),
    [sorted, favorites.owners],
  );
  const read = useLibraryQueryState("albums");
  useScreenContent(read === "ready");
  const list = useLegendListRef();
  useTabScrollToTop(list);
  const bottomInset = useChromeInset();
  const places = useMemo(
    () =>
      albumSpineEntries(albums, sort).map((entry) => ({ ...entry, index: pairRow(entry.index) })),
    [albums, sort],
  );
  const spine = useSpineEntries(places, list);
  const tile = useAlbumTileSize(spine.paddingRight);
  const { fontScale } = useWindowDimensions();
  const rowHeight = albumCardRowHeight(tile, fontScale);
  const find = useFindInLegendList(list, albums, findAlbum, true);
  const { legendProps } = useListScroll(find.initialOffset, true);
  const rows = useMemo(() => albumPairs(find.shown), [find.shown]);
  const selection = useAlbumSelection(albums);
  const rowState = useMemo(() => ({ tile, selection }), [tile, selection]);
  const renderItem = useCallback(
    ({ item }: { item: readonly AlbumRow[] }) => (
      <AlbumPair albums={item} size={tile} selection={selection} />
    ),
    [tile, selection],
  );

  if (read !== "ready")
    return <LibraryReadFeedback queryKey="albums" state={read} list="albums" shape="albums" scan />;
  if (all.length === 0) return <NothingYet message={empty} />;
  const head = (
    <CountHead
      line={strings.library.albumCount(albums.length)}
      sortControl={<BrowseSortButton list="albums" />}
      shown={albums.length}
      favorites={favorites}
    />
  );
  return (
    <FindFrame find={find} of="albums" aside={pillAside(favorites)}>
      <AnimatedLegendList
        {...legendProps}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderScrollComponent={heldAnimatedListScroll}
        ref={list}
        className="flex-1"
        data={rows}
        keyExtractor={pairKey}
        renderItem={renderItem}
        extraData={rowState}
        estimatedItemSize={rowHeight}
        getFixedItemSize={() => rowHeight}
        recycleItems
        contentContainerStyle={{
          paddingLeft: grid.margin,
          paddingRight: grid.margin,
          paddingBottom: bottomInset,
          minHeight: find.minHeight,
        }}
        initialScrollOffset={find.initialScrollOffset}
        ListHeaderComponent={
          <ListTop find={find} of="albums" spine={spine} favorites={favorites} head={head} />
        }
      />
      {spine.show && find.found === null && (
        <AlphabetSpine
          entries={spine.entries}
          onJump={spine.onJump}
          topRow={spine.topRow}
          headHeight={spine.headHeight}
        />
      )}
    </FindFrame>
  );
}
