import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useLegendListRef } from "@/lib/legendListRef";
import { useListScroll } from "@/lib/useListScroll";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import { heldAnimatedListScroll } from "@/motion/HeldScrollLock";
import { useLibraryQueryState } from "./sharedQueries";
import { LineWithActions } from "@/catalog/PlayShuffle";
import { useBrowseSort } from "./browseSort";
import { BrowseSortButton } from "./SongSortButton";
import { LibraryReadFeedback, ReadList, useWaited } from "./LibraryReadFeedback";
import { useTabScrollToTop } from "@/lib/useTabScrollToTop";
import IconStack2 from "@tabler/icons-react-native/IconStack2";
import {
  albumFindText,
  albumSpineEntries,
  artistFindText,
  browseSortHasSpine,
  favoriteOwners,
  narrowToFavorites,
  sortAlbums,
  sortNames,
  type BrowseSort,
  type FindableListKind,
  type PlaylistFindText,
} from "@wave/core";
import { useCallback, useMemo, type ReactElement, type ReactNode } from "react";
import { useFocusEffect } from "expo-router";
import { useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";

import { ListSpine } from "@/catalog/ListSpine";
import { returnPendingArtworkToSource } from "@/motion/measuredArtwork";
import { ArtistCardRow } from "@/catalog/cards/ArtistCard";
import { CountLine } from "@/catalog/CatalogLine";
import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import { EmptyState } from "@/components/EmptyState";
import { FilterPill } from "@/components/FilterPill";
import { Text } from "@/components/Text";
import { ScanProgressBanner } from "@/components/ScanProgressBanner";
import { Crossfade } from "@/motion/Crossfade";
import { MotionSlot } from "@/motion/MotionSlot";
import { useRowArrivals } from "@/motion/rowArrivals";
import { PartingRow, PartingRows } from "@/motion/PartingRows";
import { openArtistActions } from "@/playback/ActionsMenu";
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
import { useAlbums, useArtists, useFavoriteEntries, useLoadedAlbums, useScanStatus } from "./hooks";
import type { AlbumRow, ArtistRow } from "@wave/client";
import { openArtist } from "./routes";
import { SpineHead } from "./SpineHead";
import { useSpine, useSpineEntries, type Spine } from "./useSpine";

/** A list's count line, with its actions at the end ([sortControl]). */
export function ListHead({ line, sortControl }: { line: string; sortControl: ReactNode }) {
  return (
    <View style={{ paddingBottom: CELL }}>
      <ScanProgressBanner />
      <LineWithActions actions={sortControl}>
        <CountLine>{line}</CountLine>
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

/** The count line, then [favorites.empty] under it when the pill leaves nothing. */
function CountHead({
  line,
  sortControl,
  shown,
  favorites,
}: {
  line: string;
  sortControl: ReactNode;
  shown: number;
  favorites: FavoritesNarrowing;
}) {
  return (
    <>
      <ListHead line={line} sortControl={sortControl} />
      <MotionSlot>
        {favorites.owners !== null && shown === 0 && (
          <View style={{ paddingTop: CELL * 3 }}>
            <Text variant="subheadline" tone="secondary">
              {favorites.empty}
            </Text>
          </View>
        )}
      </MotionSlot>
    </>
  );
}

/**
 * A list's head: [head] under the Find field ([of]), with [favorites]' pill beside it if the list
 * has one, at full width beside the [spine] (`SpineHead`).
 */
export function ListTop({
  find,
  of,
  spine,
  favorites,
  head,
}: {
  find: FindInList;
  of: FindableListKind;
  spine: Spine;
  favorites?: FavoritesNarrowing | undefined;
  head: ReactElement;
}) {
  return (
    <SpineHead spine={spine}>
      <FindHead
        find={find}
        header={head}
        of={of}
        aside={favorites && <FavoritesPill pill={favorites.pill} />}
      />
    </SpineHead>
  );
}

/** A list, or the [empty] message in its place, which fades to the list as the scan finds something. */
export function ListOrNothing({ empty, children }: { empty: string | null; children: ReactNode }) {
  return (
    <Crossfade swapKey={empty === null ? "list" : "nothing"} style={{ flex: 1 }}>
      {empty === null ? children : <NothingYet message={empty} />}
    </Crossfade>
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
   * The list's Find ([of]): what finds each item ([by]). Its field waits above the head until the
   * list is pulled down, and narrows the list as you type.
   */
  findIn: { readonly of: FindableListKind; readonly by: (item: A) => PlaylistFindText | null };
  /** The Favorites pill beside the Find field; [items] are what it leaves. */
  favorites: FavoritesNarrowing;
  /** The sort button at the end of the count line. */
  sortControl: ReactNode;
  /** Whether the list's order is by name, so it has an A–Z spine. */
  alphabetical: boolean;
  /** The order chosen: in another one the rows fade in at their new places. */
  order: string;
};

/** A list's order by name: its rows fade in when another is chosen. */
export const browseOrder = ({ key, descending }: BrowseSort): string => `${key}:${descending}`;

const NO_SORT_KEYS: readonly string[] = [];

/** A virtualised, selectable list of names (artists) with the A–Z spine. */
function NameList<A>({
  items,
  empty,
  sortKey,
  keyOf,
  target,
  renderRow,
  findIn,
  favorites,
  sortControl,
  alphabetical,
  order,
}: NameListProps<A>) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const rowHeight = twoLineRowHeight(fontScale);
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
  const find = useFindInLegendList(list, items, findIn.by, true);
  const { arrivalOf, moveRow } = useRowArrivals(find.shown, keyOf, { scope: order });
  // Legend List draws a mounted row again only when its item or this changes, and a row knows its
  // place in the list.
  const rowState = useMemo(
    () => ({ selection, arrivalOf, rows: find.shown }),
    [selection, arrivalOf, find.shown],
  );
  const { legendProps } = useListScroll(find.initialOffset, true);
  const inset = find.found === null ? spine.rowInset : 0;
  const renderItem = useCallback(
    ({ item, index }: { item: A; index: number }) => (
      <PartingRow index={index} style={[{ marginRight: inset }, arrivalOf(keyOf(item))]}>
        {renderRow(item, selection, inset)}
      </PartingRow>
    ),
    [renderRow, selection, inset, arrivalOf, keyOf],
  );

  const head = (
    <CountHead
      line={strings.library.kindCounts.artist(items.length)}
      sortControl={sortControl}
      shown={items.length}
      favorites={favorites}
    />
  );
  return (
    <ListOrNothing empty={favorites.unfilteredCount === 0 ? empty : null}>
      <FindFrame find={find} of={findIn.of} aside={<FavoritesPill pill={favorites.pill} />}>
        <View nativeID={spine.backdropId} collapsable={false} className="flex-1">
          <PartingRows>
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
              itemLayoutAnimation={moveRow}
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
                <ListTop
                  find={find}
                  of={findIn.of}
                  spine={spine}
                  favorites={favorites}
                  head={head}
                />
              }
            />
          </PartingRows>
        </View>
        <ListSpine spine={find.found === null ? spine : undefined} />
      </FindFrame>
    </ListOrNothing>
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
    opens={artist.id}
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
  const waited = useWaited(read !== "ready");
  useScreenContent(read === "ready");
  if (read !== "ready")
    return (
      <LibraryReadFeedback queryKey="artists" state={read} list="artists" shape="artists" scan />
    );
  return (
    <ReadList waited={waited}>
      <NameList
        items={artists}
        favorites={favorites}
        empty={empty}
        sortKey={artistSort}
        keyOf={artistKey}
        target={artistsOf}
        renderRow={renderArtist}
        findIn={findArtists}
        sortControl={<BrowseSortButton list="artists" />}
        alphabetical={browseSortHasSpine(sort)}
        order={browseOrder(sort)}
      />
    </ReadList>
  );
}

const findAlbum = (album: AlbumRow): PlaylistFindText =>
  albumFindText(album.title, album.albumArtist);
const pairKey = (pair: readonly AlbumRow[]): string => pair.map((album) => album.id).join("-");
const pairRow = (index: number): number => Math.floor(index / 2);

/**
 * Library › Albums: a two-column artwork grid by title, artist, year or date added (#2659), with
 * its spine of letters, or of years or months (#2660).
 * Find in Albums waits above the head until the grid is pulled down, and
 * narrows it by title and album artist as you type; the Favorites pill
 * beside it leaves the albums with a favorite song.
 */
export function AlbumsList({ empty }: { empty: string }) {
  useFocusEffect(
    useCallback(() => {
      returnPendingArtworkToSource();
    }, []),
  );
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
  const sorted = useMemo(() => sortAlbums(all, sort), [all, sort]);
  const albums = useMemo(
    () => narrowToFavorites(sorted, favorites.owners),
    [sorted, favorites.owners],
  );
  const read = useLibraryQueryState("albums");
  const waited = useWaited(read !== "ready");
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
  const { arrivalOf, moveRow } = useRowArrivals(rows, pairKey, {
    scope: browseOrder(sort),
    arrives: read === "ready",
  });
  const rowState = useMemo(() => ({ tile, selection, arrivalOf }), [tile, selection, arrivalOf]);
  const renderItem = useCallback(
    ({ item }: { item: readonly AlbumRow[] }) => (
      <Animated.View style={arrivalOf(pairKey(item))}>
        <AlbumPair albums={item} size={tile} selection={selection} />
      </Animated.View>
    ),
    [tile, selection, arrivalOf],
  );

  if (read !== "ready")
    return <LibraryReadFeedback queryKey="albums" state={read} list="albums" shape="albums" scan />;
  const head = (
    <CountHead
      line={strings.library.albumCount(albums.length)}
      sortControl={<BrowseSortButton list="albums" />}
      shown={albums.length}
      favorites={favorites}
    />
  );
  return (
    <ReadList waited={waited}>
      <ListOrNothing empty={all.length === 0 ? empty : null}>
        <FindFrame find={find} of="albums" aside={<FavoritesPill pill={favorites.pill} />}>
          <View nativeID={spine.backdropId} collapsable={false} className="flex-1">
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
              itemLayoutAnimation={moveRow}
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
          </View>
          <ListSpine spine={find.found === null ? spine : undefined} />
        </FindFrame>
      </ListOrNothing>
    </ReadList>
  );
}
