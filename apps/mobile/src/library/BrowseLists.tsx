import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import { heldListScroll } from "@/motion/HeldScrollLock";
import { libraryQueryHasContent } from "./sharedQueries";
import { LibraryReadFeedback } from "./LibraryReadFeedback";
import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { useScrollToTop } from "expo-router";
import IconStack2 from "@tabler/icons-react-native/IconStack2";
import {
  albumFindText,
  artistFindText,
  genreFindText,
  type FindableListKind,
  type PlaylistFindText,
} from "@wave/core";
import { useCallback, useMemo, useRef, useState, type ReactElement } from "react";
import { useWindowDimensions, View } from "react-native";

import { AlphabetSpine } from "@/catalog/AlphabetSpine";
import { ArtistCardRow } from "@/catalog/cards/ArtistCard";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { NameRow } from "@/catalog/NameRow";
import { useChromeInset } from "@/chrome/chrome";
import { EmptyState } from "@/components/EmptyState";
import { FilterPill } from "@/components/FilterPill";
import { Text } from "@/components/Text";
import { ScanProgressBanner } from "@/components/ScanProgressBanner";
import { openArtistActions, openGenreActions } from "@/playback/ActionsMenu";
import type { ActionItems } from "@/playback/actionTargets";
import { selectableRow, type SelectableRowProps } from "@/selection/selectableRow";
import { useListSelection, type ListSelection } from "@/selection/useListSelection";

import {
  albumCardRowHeight,
  albumPairs,
  AlbumPair,
  useAlbumSelection,
  useAlbumTileSize,
} from "./AlbumGrid";
import { FindFrame, FindHead, useFindInLegendList } from "./FindInPlaylist";
import { useAlbums, useArtists, useFavoriteEntries, useGenres, useScanStatus } from "./hooks";
import type { AlbumRow, ArtistRow, GenreRow } from "@wave/client";
import { openArtist, openGenre } from "./routes";
import { useSpine } from "./useSpine";

/** The Favorites filter (mock): its pill and whether it's on. */
type FavoritesFilter = { readonly on: boolean; readonly toggle: () => void };

function ListHead({ line }: { line: string }) {
  return (
    <View style={{ paddingBottom: CELL }}>
      <ScanProgressBanner />
      <CatalogLine>{line}</CatalogLine>
    </View>
  );
}

/** Shown under the head while the Favorites filter leaves nothing. */
function NoFavorites({ message }: { message: string }) {
  return (
    <View style={{ paddingVertical: CELL * 6, alignItems: "center" }}>
      <Text variant="subheadline" tone="secondary" className="text-center">
        {message}
      </Text>
    </View>
  );
}

/** Mock: the albums and artists that have a favorite song in the Library. */
function useFavoriteOwners(albums: readonly AlbumRow[]) {
  const entries = useFavoriteEntries();
  return useMemo(() => {
    const albumIds = new Set<number>();
    const artistIds = new Set<number>();
    for (const entry of entries ?? []) {
      if (entry.source !== "library") continue;
      albumIds.add(entry.track.albumId);
      for (const id of entry.track.artistIds) artistIds.add(id);
    }
    for (const album of albums)
      if (albumIds.has(album.id)) for (const id of album.albumArtistIds) artistIds.add(id);
    return { albumIds, artistIds };
  }, [entries, albums]);
}

/** The Favorites pill, beside the Find field. */
function FavoritesPill({ filter }: { filter: FavoritesFilter }) {
  const { strings } = useLocalisation();
  return (
    <FilterPill
      label={strings.library.favoritesFilter}
      selected={filter.on}
      onPress={filter.toggle}
    />
  );
}

function useFavoritesFilter(): FavoritesFilter {
  const [on, setOn] = useState(false);
  return useMemo(() => ({ on, toggle: () => setOn((was) => !was) }), [on]);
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
  /** A row; [selection] tells it whether the list is selecting and what's checked. */
  renderRow: (item: A, selection: ListSelection<A>) => ReactElement;
  /**
   * Find in Artists or Genres ([of]): what finds each item ([by]). Its field
   * waits above the head until the list is pulled down, and narrows the list
   * as you type.
   */
  findIn?: { readonly of: FindableListKind; readonly by: (item: A) => PlaylistFindText | null };
  filter?: FavoritesFilter & { readonly empty: string };
};

const unfindable = (): null => null;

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
  filter,
}: NameListProps<A>) {
  const { strings } = useLocalisation();
  const list = useRef<LegendListRef>(null);
  useScrollToTop(list);
  const bottomInset = useChromeInset();
  const sortKeys = useMemo(() => items.map(sortKey), [items, sortKey]);
  const spine = useSpine(sortKeys, list);
  const selection = useListSelection({ items, keyOf, target });
  const findable = findIn !== undefined;
  const find = useFindInLegendList(list, items, findIn?.by ?? unfindable, findable);
  const renderItem = useCallback(
    ({ item }: { item: A }) => renderRow(item, selection),
    [renderRow, selection],
  );

  if (items.length === 0 && filter?.on !== true) return <NothingYet message={empty} />;
  const head = <ListHead line={strings.library.kindCounts[noun](items.length)} />;
  const aside = filter === undefined ? undefined : <FavoritesPill filter={filter} />;
  return (
    <FindFrame find={find} of={findIn?.of} inset={spine.paddingRight} aside={aside}>
      <LegendList
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderScrollComponent={heldListScroll}
        ref={list}
        className="flex-1"
        data={find.shown}
        keyExtractor={keyOf}
        renderItem={renderItem}
        extraData={selection}
        estimatedItemSize={grid.row}
        getFixedItemSize={() => grid.row}
        recycleItems
        contentContainerStyle={{
          paddingLeft: grid.margin,
          paddingRight: spine.paddingRight,
          paddingBottom: bottomInset,
          minHeight: findable ? find.minHeight : undefined,
        }}
        initialScrollOffset={findable ? find.initialScrollOffset : undefined}
        ListHeaderComponent={
          findIn === undefined ? (
            head
          ) : (
            <FindHead find={find} header={head} of={findIn.of} aside={aside} />
          )
        }
        ListEmptyComponent={
          filter?.on === true ? <NoFavorites message={filter.empty} /> : undefined
        }
      />
      {spine.show && find.found === null && (
        <AlphabetSpine entries={spine.entries} onJump={spine.onJump} topRow={spine.topRow} />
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

/** Library › Artists: track and album artists, sorted ignoring The/A/An and accents. */
export function ArtistsList({ empty }: { empty: string }) {
  const { strings } = useLocalisation();
  const allArtists = useArtists();
  const albums = useAlbums();
  const owners = useFavoriteOwners(albums);
  const favorites = useFavoritesFilter();
  const artists = useMemo(
    () => (favorites.on ? allArtists.filter((a) => owners.artistIds.has(a.id)) : allArtists),
    [favorites.on, allArtists, owners],
  );
  const filter = useMemo(
    () => ({ ...favorites, empty: strings.library.noFavoriteArtists }),
    [favorites, strings],
  );
  useScreenContent(libraryQueryHasContent("artists"));
  if (!libraryQueryHasContent("artists"))
    return <LibraryReadFeedback queryKey="artists" list="artists" shape="artists" scan />;
  return (
    <NameList
      items={artists}
      noun="artist"
      empty={empty}
      sortKey={artistSort}
      keyOf={artistKey}
      target={artistsOf}
      renderRow={renderArtist}
      findIn={findArtists}
      filter={filter}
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
/** A genre's row, its song count in the language Wave reads in. */
function GenreNameRow({ genre, ...press }: { genre: GenreRow } & SelectableRowProps) {
  const { strings } = useLocalisation();
  return (
    <NameRow name={genre.name} detail={strings.library.songCount(genre.trackCount)} {...press} />
  );
}

const renderGenre = (genre: GenreRow, selection: ListSelection<GenreRow>) => (
  <GenreNameRow
    genre={genre}
    {...selectableRow(
      genre,
      selection,
      () => openGenre(genre.id, genre),
      (options) => openGenreActions(genre, options),
    )}
  />
);

export function GenresList({ empty }: { empty: string }) {
  const genres = useGenres();
  useScreenContent(libraryQueryHasContent("genres"));
  if (!libraryQueryHasContent("genres"))
    return <LibraryReadFeedback queryKey="genres" list="genres" shape="genres" scan />;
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
    />
  );
}

const findAlbum = (album: AlbumRow): PlaylistFindText =>
  albumFindText(album.title, album.albumArtist);
const pairKey = (pair: readonly AlbumRow[]): string => pair.map((album) => album.id).join("-");
const pairRow = (index: number): number => Math.floor(index / 2);

/**
 * Library › Albums: a two-column artwork grid by title, with the A–Z spine.
 * Find in Albums waits above the head until the grid is pulled down, and
 * narrows it by title and album artist as you type.
 */
export function AlbumsList({ empty }: { empty: string }) {
  const { strings } = useLocalisation();
  const allAlbums = useAlbums();
  const owners = useFavoriteOwners(allAlbums);
  const favorites = useFavoritesFilter();
  const albums = useMemo(
    () => (favorites.on ? allAlbums.filter((a) => owners.albumIds.has(a.id)) : allAlbums),
    [favorites.on, allAlbums, owners],
  );
  useScreenContent(libraryQueryHasContent("albums"));
  const list = useRef<LegendListRef>(null);
  useScrollToTop(list);
  const bottomInset = useChromeInset();
  const sortKeys = useMemo(() => albums.map((album) => album.titleSort), [albums]);
  const spine = useSpine(sortKeys, list, pairRow);
  const tile = useAlbumTileSize(spine.paddingRight);
  const { fontScale } = useWindowDimensions();
  const rowHeight = albumCardRowHeight(tile, fontScale);
  const find = useFindInLegendList(list, albums, findAlbum, true);
  const rows = useMemo(() => albumPairs(find.shown), [find.shown]);
  const selection = useAlbumSelection(albums);
  const rowState = useMemo(() => ({ tile, selection }), [tile, selection]);
  const renderItem = useCallback(
    ({ item }: { item: readonly AlbumRow[] }) => (
      <AlbumPair albums={item} size={tile} selection={selection} />
    ),
    [tile, selection],
  );

  if (!libraryQueryHasContent("albums"))
    return <LibraryReadFeedback queryKey="albums" list="albums" shape="albums" scan />;
  if (allAlbums.length === 0) return <NothingYet message={empty} />;
  const head = <ListHead line={strings.library.albumCount(albums.length)} />;
  const aside = <FavoritesPill filter={favorites} />;
  return (
    <FindFrame find={find} of="albums" inset={spine.paddingRight} aside={aside}>
      <LegendList
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderScrollComponent={heldListScroll}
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
          paddingRight: spine.paddingRight,
          paddingBottom: bottomInset,
          minHeight: find.minHeight,
        }}
        initialScrollOffset={find.initialScrollOffset}
        ListHeaderComponent={<FindHead find={find} header={head} of="albums" aside={aside} />}
        ListEmptyComponent={
          favorites.on ? <NoFavorites message={strings.library.noFavoriteAlbums} /> : undefined
        }
      />
      {spine.show && find.found === null && (
        <AlphabetSpine entries={spine.entries} onJump={spine.onJump} topRow={spine.topRow} />
      )}
    </FindFrame>
  );
}
