import { AnimatedLegendList } from "@legendapp/list/reanimated";
import {
  Children,
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { useWindowDimensions, type ScrollViewInstance } from "react-native";

import { StagedSections } from "@/components/StagedSections";
import { useLegendRowRef } from "@/lib/legendListRef";

import { HeldScrollView, heldAnimatedListScroll } from "@/motion/HeldScrollLock";
import { tileTransition } from "@/motion/rowTransition";

import { CELL, grid } from "./grid";

/** Covers on a row leave the next one peeking in at the right edge, so the row reads as scrollable. */
export const COVER_ROW_TILE = CELL * 19;

/**
 * The Library's Recently added shelf (#2367): 104 dp covers 12 dp apart, each
 * caption 8 dp under its cover, the section 32 dp under the entries, so three
 * whole covers with their captions sit above the mini player on the S24+.
 */
export const COMPACT_SHELF = {
  tile: CELL * 13,
  gap: CELL * 1.5,
  captionTop: CELL,
  top: CELL * 4,
} as const;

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
 * `gap` sets the space between tiles (the compact shelf's, `COMPACT_SHELF`).
 * `staged` mounts only the tiles on screen in its first frame and the rest in
 * the frames after (#1355), for rows of `COVER_ROW_TILE` tiles unless `tile`
 * gives their width.
 *
 * `recycled` (#1556, Home's carousels) mounts only the tiles on screen and a
 * little ahead, and reuses a tile scrolled off for the one scrolling on: a
 * Home shown again lays out a few tiles a row, not every one. Its tiles are
 * keyed, and keep no state of their own that belongs to an item (Legend
 * List's recycling); covers set their recycling key (`Artwork`). The tiles on
 * screen close up or make room when one leaves or comes in.
 */
export function CoverRow({
  children,
  staged = false,
  recycled = false,
  tile = COVER_ROW_TILE,
  gap = grid.gutter,
  scroll,
}: {
  children: ReactNode;
  staged?: boolean;
  recycled?: boolean;
  tile?: number;
  /** Space between tiles: a gutter unless given (the compact shelf's). */
  gap?: number;
  /** The row's own scroll view, for a screen that puts it back at its start; not [recycled]'s. */
  scroll?: RefObject<ScrollViewInstance | null>;
}) {
  const { width } = useWindowDimensions();
  const list = useLegendRowRef();
  const style = { marginHorizontal: -grid.margin };
  const contentContainerStyle = { paddingHorizontal: grid.margin, gap };
  if (recycled) {
    const tiles = Children.toArray(children).filter(isValidElement);
    return (
      <AnimatedLegendList
        ref={list}
        data={tiles}
        keyExtractor={keyOf}
        renderItem={renderTile}
        horizontal
        recycleItems
        estimatedItemSize={tile}
        estimatedListSize={{ width, height: tile }}
        renderScrollComponent={heldAnimatedListScroll}
        itemLayoutAnimation={tileTransition}
        showsHorizontalScrollIndicator={false}
        style={style}
        contentContainerStyle={contentContainerStyle}
      />
    );
  }
  return (
    <HeldScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={style}
      contentContainerStyle={contentContainerStyle}
    >
      {staged ? (
        <StagedSections name="CoverRow" estimate={tile} gap={gap} viewport={width}>
          {children}
        </StagedSections>
      ) : (
        children
      )}
    </HeldScrollView>
  );
}
