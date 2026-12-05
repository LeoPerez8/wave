import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import IconStack2 from "@tabler/icons-react-native/IconStack2";
import { useScrollToTop } from "expo-router";
import { useCallback, useMemo, useRef } from "react";
import { View, useWindowDimensions } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { grid } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useScreenContent } from "@/lib/screenTiming";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import {
  AlbumPair,
  albumCardRowHeight,
  albumPairs,
  useAlbumSelection,
  useAlbumTileSize,
} from "@/library/AlbumGrid";
import { LibraryReadNote } from "@/library/LibraryReadFeedback";
import { useRecentlyAddedPage } from "@/home/homePageData";
import { useLocalisation } from "@/localisation/localisation";
import { heldListScroll } from "@/motion/HeldScrollLock";
import { useRenderCount } from "@/perf/perf";

const pairKey = (pair: readonly { readonly id: number }[]): string =>
  pair.map((album) => album.id).join("-");
const NO_ALBUMS: readonly import("@wave/client").AlbumRow[] = [];

/** Home's full Recently added album list, ordered newest added first. */
export default function RecentlyAddedPage() {
  useRenderCount("RecentlyAddedPage");
  const { strings } = useLocalisation();
  const albums = useRecentlyAddedPage();
  const list = useRef<LegendListRef>(null);
  useScrollToTop(list);
  const bottomInset = useChromeInset();
  const tile = useAlbumTileSize(0);
  const { fontScale } = useWindowDimensions();
  const rowHeight = albumCardRowHeight(tile, fontScale);
  const rows = useMemo(() => albumPairs(albums ?? NO_ALBUMS), [albums]);
  const selection = useAlbumSelection(albums ?? NO_ALBUMS);
  const renderItem = useCallback(
    ({ item }: { item: (typeof rows)[number] }) => (
      <AlbumPair albums={item} size={tile} selection={selection} />
    ),
    [selection, tile],
  );
  useScreenContent(albums !== undefined);

  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <LegendList
        renderScrollComponent={heldListScroll}
        ref={list}
        className="flex-1"
        data={rows}
        keyExtractor={pairKey}
        renderItem={renderItem}
        extraData={selection.selection}
        estimatedItemSize={rowHeight}
        getFixedItemSize={() => rowHeight}
        recycleItems
        contentContainerStyle={{
          paddingHorizontal: grid.margin,
          paddingBottom: bottomInset,
        }}
        ListHeaderComponent={
          <>
            <ScreenHeader title={strings.home.sections["recently-added"]} />
            {albums === undefined ? null : (
              <CatalogLine>{strings.library.albumCount(albums.length)}</CatalogLine>
            )}
          </>
        }
        ListEmptyComponent={
          albums === undefined ? (
            <LibraryReadNote queryKey="home:recentlyAddedPage" list="albums" shape="albums" />
          ) : (
            <EmptyState
              icon={IconStack2}
              title={strings.library.nothingHereYet}
              message={strings.library.nothingHereYet}
            />
          )
        }
      />
    </View>
  );
}
