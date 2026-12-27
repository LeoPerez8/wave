import { fullRadius } from "@wave/core";
import { CELL, grid } from "@/catalog/grid";
import { ShortcutGrid } from "./ShortcutPages";
import { useLocalisation } from "@/localisation/localisation";
import { View, useWindowDimensions } from "react-native";

import { COVER_ROW_TILE, CoverRow } from "@/catalog/CoverRow";
import { SLEEVE_ROOM } from "@/catalog/cards/PlaylistCard";
import { TILE_SLEEVES } from "@/catalog/cards/sleeves";
import {
  HiddenSkeletonBox,
  HiddenSkeletonLine,
  AlbumCardSkeleton,
  SKELETON_TILES,
  SkeletonGroup,
} from "@/catalog/Skeletons";

/**
 * The Discover mixes row while the first mixes build (Core's
 * `discoverMixesSection`): placeholder tiles in the mixes' layout and size.
 * It holds still: an animated pulse would make the glass chrome re-blur on
 * every frame (issue #93), and stillness is what reduce motion asks for anyway.
 * Home's From your library waits in the same tiles, under its own [label].
 */
export function DiscoverMixesSkeleton({
  label,
  shortcuts,
}: {
  label?: string;
  shortcuts?: boolean;
}) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  if (shortcuts)
    return (
      <SkeletonGroup label={label ?? strings.discover.buildingMixes}>
        <ShortcutGrid
          shortcuts={Array.from({ length: 6 }, (_, index) => (
            <View key={index} className="flex-row items-center" style={{ gap: CELL }}>
              <HiddenSkeletonBox
                width={grid.rowCover}
                height={grid.rowCover}
                radius={fullRadius(grid.rowCover)}
              />
              <View className="flex-1">
                <HiddenSkeletonLine lineHeight={CELL * 2 * fontScale} width="75%" />
              </View>
            </View>
          ))}
        />
      </SkeletonGroup>
    );
  return (
    <SkeletonGroup label={label ?? strings.discover.buildingMixes}>
      <CoverRow>
        {Array.from({ length: SKELETON_TILES }, (_, index) => (
          <View key={index} style={{ width: COVER_ROW_TILE, paddingTop: SLEEVE_ROOM }}>
            <View
              className="bg-fill"
              style={{
                position: "absolute",
                top: 0,
                left: COVER_ROW_TILE * 0.12,
                width: COVER_ROW_TILE * 0.76,
                height: TILE_SLEEVES.edge,
                borderRadius: TILE_SLEEVES.edge,
              }}
            />
            <View
              className="bg-fill"
              style={{
                position: "absolute",
                top: SLEEVE_ROOM / 2,
                left: COVER_ROW_TILE * 0.06,
                width: COVER_ROW_TILE * 0.88,
                height: TILE_SLEEVES.edge,
                borderRadius: TILE_SLEEVES.edge,
              }}
            />
            <AlbumCardSkeleton size={COVER_ROW_TILE} fontScale={fontScale} />
          </View>
        ))}
      </CoverRow>
    </SkeletonGroup>
  );
}
