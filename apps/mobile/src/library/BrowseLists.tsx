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
  withFavorites,
  type FindableListKind,
  type PlaylistFindText,
  type WithFavorites,
} from "@wave/core";
import { useCallback, useMemo, useRef, type ReactElement } from "react";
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
import { useFavoritesFilter, type FavoritesFilter } from "./favoritesFilter";
import { FindFrame, FindHead, useFindInLegendList } from "./FindInPlaylist";
import { useAlbums, useArtists, useFavoriteEntries, useGenres, useScanStatus } from "./hooks";
import type { AlbumRow, ArtistRow, GenreRow } from "@wave/client";
import { openArtist, openGenre } from "./routes";
import { useSpine } from "./useSpine";

function ListHead({ line }: { line: string }) {
  return (
    <View style={{ paddingBottom: CELL }}>
      <ScanProgressBanner />
      <CatalogLine>{line}</CatalogLine>
    </View>
  );
}

/** The Favorites pill, after the Find field on its row. */
function FavoritesPill({ pill }: { pill: FavoritesFilter }) {
  const { strings } = useLocalisation();
  return (
    <FilterPill label={strings.library.favoritesFilter} selected={pill.on} onPress={pill.toggle} />
  );
}

/** Under the list's head while the Favorites pill leaves nothing. */
function NoFavorites({ message }: { message: string }) {
  return (
    <View style={{ paddingTop: CELL * 3 }}>
      <Text variant="subheadline" tone="secondary">
        {message}
      </Text>
    </View>
  );
}

/**
 * The albums and artists with a favorite song in the Library (Core's
 * `withFavorites`), read only while [on]; null until the favorites are read.
 * Re-read when a star or a song changes, so the list follows the stars.
 */
function useWithFavorites(on: boolean, albums: readonly AlbumRow[]): WithFavorites | null {
  const favorites = useFavoriteEntries(on);
  return useMemo(
    () => (on && favorites !== undefined ? withFavorites(favorites, albums) : null),
    [on, favorites, albums],
  );
}

const NOTHING: readonly never[] = [];

/**
 * What a list shows with its Favorites pill: [items] whole while it's off,
 * else those whose id is in [passing] (nothing until it's read), in order.
 */
function useFiltered<A extends { readonly id: number }>(
  items: readonly A[],
  on: boolean,
  passing: ReadonlySet<number> | undefined,
): readonly A[] {
  return useMemo(() => {
    if (!on) return items;
    if (passing === undefined) return NOTHING;
    return items.filter((item) => passing.has(item.id));
  }, [items, on, passing]);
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
  /**
   * The Favorites pill beside the Find field: [items] are what it leaves,
   * [all] whether the Library has any at all, and [empty] the line shown
   * when it leaves nothing ([ready]: the favorites are read).
   */
  favorites?: {
    readonly pill: FavoritesFilter;
    readonly all: number;
    readonly ready: boolean;
    readonly empty: string;
  };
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
  favorites,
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

  if ((favorites?.all ?? items.length) === 0) return <NothingYet message={empty} />;
  const count = <ListHead line={strings.library.kindCounts[noun](items.length)} />;
  const head =
    favorites?.pill.on === true && favorites.ready && items.length === 0 ? (
      <>
        {count}
        <NoFavorites message={favorites.empty} />
      </>
    ) : (
      count
    );
  const aside = favorites === undefined ? undefined : <FavoritesPill pill={favorites.pill} />;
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
            <FindHead
              find={find}
              header={head}
              of={findIn.of}
              aside={aside}
              inset={spine.paddingRight}
            />
          )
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
  const all = useArtists();
  const pill = useFavoritesFilter("artists");
  const passing = useWithFavorites(pill.on, useAlbums(pill.on));
  const artists = useFiltered(all, pill.on, passing?.artistIds);
  const favorites = useMemo(
    () => ({
      pill,
      all: all.length,
      ready: passing !== null,
      empty: strings.library.noFavoriteArtists,
    }),
    [pill, all.length, passing, strings],
  );
  useScreenContent(libraryQueryHasContent("artists"));
  if (!libraryQueryHasContent("artists"))
    return <LibraryReadFeedback queryKey="artists" list="artists" shape="artists" scan />;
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
 * narrows it by title and album artist as you type; the Favorites pill
 * beside it leaves the albums with a favorite song.
 */
export function AlbumsList({ empty }: { empty: string }) {
  const { strings } = useLocalisation();
  const all = useAlbums();
  const pill = useFavoritesFilter("albums");
  const passing = useWithFavorites(pill.on, all);
  const albums = useFiltered(all, pill.on, passing?.albumIds);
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
  if (all.length === 0) return <NothingYet message={empty} />;
  const count = <ListHead line={strings.library.albumCount(albums.length)} />;
  const head =
    pill.on && passing !== null && albums.length === 0 ? (
      <>
        {count}
        <NoFavorites message={strings.library.noFavoriteAlbums} />
      </>
    ) : (
      count
    );
  const aside = <FavoritesPill pill={pill} />;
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
        ListHeaderComponent={
          <FindHead
            find={find}
            header={head}
            of="albums"
            aside={aside}
            inset={spine.paddingRight}
          />
        }
      />
      {spine.show && find.found === null && (
        <AlphabetSpine entries={spine.entries} onJump={spine.onJump} topRow={spine.topRow} />
      )}
    </FindFrame>
  );
}
