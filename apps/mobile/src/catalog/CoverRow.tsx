import { LegendList } from "@legendapp/list/react-native";
import {
  Children,
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { ScrollView, useWindowDimensions } from "react-native";

import { StagedSections } from "@/components/StagedSections";

import { useListScrollable } from "@/motion/heldTouch";

import { CELL, grid } from "./grid";

/** Covers on a row leave the next one peeking in at the right edge, so the row reads as scrollable. */
export const COVER_ROW_TILE = CELL * 19;

const keyOf = (tile: ReactElement) => String(tile.key);

/**
 * A tile drawn into a recycled cell: the same component given the next item's
 * props, so its native views are reused. The tile's own key would remount it.
 */
const renderTile = ({ item }: { item: ReactElement }) =>
  createElement(item.type, item.props as Record<string, unknown>);

/**
 * A row that scrolls sideways, edge to edge, inside a screen that keeps the
 * side margin: Home's shelves and an artist page's album
 * shelves. Its tiles sit a gutter apart, the first one on the margin.
 * `staged` mounts only the tiles on screen in its first frame and the rest in
 * the frames after (#1355), for rows of `COVER_ROW_TILE` tiles unless `tile`
 * gives their width.
 *
 * `recycled` (#1556, Home's carousels) mounts only the tiles on screen and a
 * little ahead, and reuses a tile scrolled off for the one scrolling on: a
 * Home shown again lays out a few tiles a row, not every one. Its tiles are
 * keyed, and keep no state of their own that belongs to an item (Legend
 * List's recycling); covers set their recycling key (`Artwork`).
 */
export function CoverRow({
  children,
  staged = false,
  recycled = false,
  tile = COVER_ROW_TILE,
}: {
  children: ReactNode;
  staged?: boolean;
  recycled?: boolean;
  tile?: number;
}) {
  const scrollable = useListScrollable();
  const { width } = useWindowDimensions();
  const style = { marginHorizontal: -grid.margin };
  const contentContainerStyle = { paddingHorizontal: grid.margin, gap: grid.gutter };
  if (recycled) {
    const tiles = Children.toArray(children).filter(isValidElement);
    return (
      <LegendList
        data={tiles}
        keyExtractor={keyOf}
        renderItem={renderTile}
        horizontal
        recycleItems
        estimatedItemSize={tile}
        estimatedListSize={{ width, height: tile }}
        scrollEnabled={scrollable}
        showsHorizontalScrollIndicator={false}
        style={style}
        contentContainerStyle={contentContainerStyle}
      />
    );
  }
  return (
    <ScrollView
      scrollEnabled={scrollable}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={style}
      contentContainerStyle={contentContainerStyle}
    >
      {staged ? (
        <StagedSections name="CoverRow" estimate={tile} gap={grid.gutter} viewport={width}>
          {children}
        </StagedSections>
      ) : (
        children
      )}
    </ScrollView>
  );
}
