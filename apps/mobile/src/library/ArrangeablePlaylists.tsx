import { rowIcon } from "@/components/rowIcon";
import { usePageListOffset } from "@/lib/useListScroll";
import IconGripVertical from "@tabler/icons-react-native/IconGripVertical";
import {
  ICON,
  playlistFindText,
  type PlaylistFindText,
  type PlaylistLayout,
  type ShownPlaylists,
} from "@wave/core";
import { useIsFocused } from "expo-router";
import { useTabScrollToTop } from "@/lib/useTabScrollToTop";
import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { useWindowDimensions, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";

import { CAPTION_TOP, titleLineHeight } from "@/catalog/cards/CardParts";
import { HeldAnimatedScrollView } from "@/motion/HeldScrollLock";
import { useReducedMotion } from "@/motion/motionDuration";
import { MotionMark, usePresence } from "@/motion/MotionPresence";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { arrivedKeys } from "@/motion/rowArrivals";
import { visibleCellTransition } from "@/motion/visibleCellTransition";
import { CELL, grid } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import { useRenderCost } from "@/lib/renderCost";
import { useThemeColor } from "@/theme/useThemeColor";

import { FindFrame, FindHead, useFindInList } from "./FindInPlaylist";
import {
  useDragCell,
  useListDrag,
  type DragCells,
  type DragHandlers,
  type DragState,
  type ListDrag,
} from "./listDrag";
import type { PlaylistRow } from "@wave/client";
import { moveShownPlaylist } from "./playlistOrder";

const RowGripVertical = rowIcon(IconGripVertical);

/** The handle's touch target across: 48 dp, the handle drawn at its end. */
const GRIP_TARGET = grid.stateCell + CELL * 2;
/** Room a tile's name leaves at its end for the handle drawn over it. */
export const TILE_GRIP_INSET = CELL * 4;
/** Where the playlists sit: a cell per playlist, [columns] to a row. */
interface Cells extends DragCells {
  /** A cell's own width, or undefined for the full width (one column). */
  readonly tile: number | undefined;
}

/**
 * What every cell draws alike, read once for the list rather than by each cell
 * (#1591): a cell then reads no theme and no window size of its own.
 */
interface CellLook {
  /** Under the dragged playlist in the list layout; none on a tile. */
  readonly lifted: string | undefined;
  /** The handle's tone. */
  readonly grip: string;
  /** The name's line height at the font size in use. */
  readonly titleHeight: number;
}

type CellProps = {
  index: number;
  cells: Cells;
  look: CellLook;
  layout: PlaylistLayout;
  drag: DragState;
  /** Whether the playlist can be dragged: not while selecting, nor while Find narrows the list. */
  arrangeable: boolean;
  playlist: PlaylistRow;
  renderPlaylist: Props["renderPlaylist"];
  renderListMenu: Props["renderListMenu"];
  handlers: DragHandlers;
  /** How many drops have moved a playlist (`useListDrag`). */
  landings: number;
  /** Newly opened pages don't animate their parked rows into view. */
  inSight: boolean;
  /** Made or imported with the list on screen: it fades in. */
  fresh: boolean;
  /** One shared system setting gates every cell's layout transition. */
  reduced: boolean;
};

/**
 * A playlist in its cell, with a handle to drag it elsewhere: at the row's
 * end in the list, over the end of the name's line on a tile. Other
 * playlists step aside, back or on one place, as it passes them. Memoised on
 * props that keep their identity, so a re-render of the list (its window
 * moving) draws only the cells it adds.
 */
const ArrangeableCell = memo(function ArrangeableCell({
  index,
  cells,
  look,
  layout,
  drag,
  arrangeable,
  playlist,
  renderPlaylist,
  renderListMenu,
  handlers,
  landings,
  inSight,
  fresh,
  reduced,
}: CellProps) {
  const at = usePresence(playlist.id, arrangeable);
  const children = renderPlaylist(playlist, index, arrangeable);
  const { columns, width, height } = cells;
  const list = layout === "list";
  const { titleHeight } = look;
  const gripHeight = Math.max(GRIP_TARGET, titleHeight + CELL * 2);
  const {
    style: cellStyle,
    grip,
    back,
  } = useDragCell({
    drag,
    index,
    cells,
    enabled: arrangeable,
    liftedColor: look.lifted,
    landings,
    handlers,
  });
  const content = (
    <LayoutAnimationConfig skipEntering>
      <Animated.View key={layout} entering={inSight && !reduced ? enterContent : undefined}>
        {children}
      </Animated.View>
    </LayoutAnimationConfig>
  );

  const handle = (
    <GestureDetector gesture={grip}>
      <View
        accessible={false}
        importantForAccessibility={list ? "no" : "no-hide-descendants"}
        className="items-end justify-center"
        style={
          list
            ? { width: GRIP_TARGET, height: cells.height }
            : {
                position: "absolute",
                right: 0,
                // Centred on the name's line, which sits under the cover (plain here, no sleeves).
                top: (cells.tile ?? 0) + CAPTION_TOP + (titleHeight - gripHeight) / 2,
                width: GRIP_TARGET,
                height: gripHeight,
              }
        }
      >
        {/* Hidden, not removed, while selecting or finding: the cells keep their size. */}
        {/* The row's dots open its menu on tap. A hold activates the parent pan and cancels the tap. */}
        {at && (
          <MotionMark at={at}>
            {list ? (
              renderListMenu(playlist)
            ) : (
              <RowGripVertical
                size={ICON.settings.size}
                color={look.grip}
                strokeWidth={ICON.button.stroke}
              />
            )}
          </MotionMark>
        )}
      </View>
    </GestureDetector>
  );

  const column = index % columns;
  return (
    <Animated.View
      // Placed by index: only a window of rows is mounted (see `rowWindow`).
      style={[
        {
          position: "absolute",
          top: Math.floor(index / columns) * height - back.y,
          left: column * width - back.x,
          ...(cells.tile === undefined ? { right: back.x } : { width: cells.tile }),
        },
        cellStyle,
      ]}
      layout={inSight && !reduced ? visibleCellTransition : undefined}
      entering={fresh && inSight && !reduced ? enterContent : undefined}
      exiting={inSight && !reduced ? leaveContent : undefined}
    >
      {list ? (
        <View className="flex-row items-center">
          <View className="flex-1">{content}</View>
          {handle}
        </View>
      ) : (
        <View>
          {content}
          {handle}
        </View>
      )}
    </Animated.View>
  );
});

type Props = {
  /** In the order the list shows them, the pinned ones on top. */
  list: ShownPlaylists<PlaylistRow>;
  layout: PlaylistLayout;
  /** The cover's side in this layout's tiles. */
  tile: number;
  /** A row's height in this layout, gap included. */
  rowHeight: number;
  /** The least room over the first playlist as the list opens, from the top of the window. */
  above: number;
  /** Whether the list is in selection mode: handles hide, nothing drags. */
  selecting: boolean;
  /** The personal tab is active; hidden lists do not answer tab re-taps. */
  active?: boolean | undefined;
  /**
   * The list's head (the count, Import Playlists and New Playlist), under the
   * Find field, stepping aside while a query narrows the list.
   */
  header: ReactElement;
  /**
   * Under the Find field, above the head, staying while a query narrows the
   * list (the batch's "Importing playlists · 12 of 80").
   */
  lead?: ReactNode;
  /** In List the same target opens the menu on tap and reorders on hold. */
  renderListMenu: (playlist: PlaylistRow) => ReactNode;
  /**
   * Draws the playlist at [index] of the playlists shown as the layout shows
   * it; [arrangeable] says whether it can be moved (not while selecting or
   * while Find narrows the list).
   */
  renderPlaylist: (playlist: PlaylistRow, index: number, arrangeable: boolean) => ReactNode;
};

const NO_KEYS: ReadonlySet<string> = new Set();
const keyOf = (playlist: PlaylistRow): string => String(playlist.id);

/** What finds a playlist in Find in Playlists: its name alone. */
const playlistFind = (playlist: PlaylistRow): PlaylistFindText => playlistFindText(playlist.name);

/**
 * The Playlists list in any layout and any sort: each playlist has a handle
 * that drags it to a new place (scrolling the list near its edges), across a
 * grid's columns as well as down, inside its own group (the pinned ones, or the rest). A drop keeps the new order at once,
 * everywhere, switching to Custom from the order on screen under another sort.
 * Find in Playlists waits above the head until the list is pulled down; a
 * query narrows the list to the playlists found, in the list's sort with the
 * pinned ones among the rest, and nothing drags until it's cleared.
 */
export function ArrangeablePlaylists(props: Props) {
  // The router's focus as this render has it: `navigation.isFocused()` still says no while a push
  // renders the screen it opens, which mounted two screens of rows in its first frame (#2691).
  // Kept from the mount and read apart from the list, which going to and fro then leaves alone.
  const focused = useIsFocused();
  const [inSight] = useState(focused);
  return <PlaylistCells {...props} inSight={inSight} />;
}

const PlaylistCells = memo(function PlaylistCells({
  list,
  layout,
  tile,
  rowHeight,
  above,
  selecting,
  active = true,
  header,
  lead,
  renderPlaylist,
  renderListMenu,
  inSight,
}: Props & { inSight: boolean }) {
  // A scroll or a drag renders the list here, without PlaylistsList (#1490).
  useRenderCost("ArrangeablePlaylists");
  const bottomInset = useChromeInset();
  const reduced = useReducedMotion();
  const columns = layout === "grid" ? 2 : 1;
  const cells: Cells = useMemo(
    () => ({
      columns,
      width: tile + grid.gutter,
      height: rowHeight,
      tile: layout === "list" ? undefined : tile,
    }),
    [columns, tile, rowHeight, layout],
  );
  const fill = useThemeColor("fill");
  const secondary = useThemeColor("secondary");
  const { fontScale } = useWindowDimensions();
  const look: CellLook = useMemo(
    () => ({
      lifted: layout === "list" ? fill : undefined,
      grip: secondary,
      titleHeight: titleLineHeight(fontScale),
    }),
    [layout, fill, secondary, fontScale],
  );
  // The scroll handles Find keeps the list's place with, once the drag machinery has them.
  const scrolling = useRef<ListDrag | null>(null);
  const find = useFindInList(list.sorted, playlistFind, {
    offset: () => scrolling.current?.drag.scroll.get() ?? 0,
    scrollTo: (y) => scrolling.current?.scrollRef.current?.scrollTo({ y, animated: false }),
  });
  // One object for the list's life: a new one on a re-render (Keep Find Field Visible
  // toggled) would snap the list back to where it opened.
  const [contentOffset] = useState(() => ({ x: 0, y: find.initialOffset }));
  const shown = find.found === null ? list.playlists : find.shown;
  const arrangeable = !selecting && find.found === null;
  const listDrag = useListDrag({
    count: shown.length,
    cells,
    bottomInset,
    initialOffset: find.initialOffset,
    above,
    inSight,
    boundary: list.pinnedCount,
    move: (from, to) => moveShownPlaylist(list, from, to),
  });
  useLayoutEffect(() => {
    scrolling.current = listDrag;
  });
  usePageListOffset(listDrag.drag.scroll, find.initialOffset, true);
  const { scrollRef } = listDrag;
  const [known, setKnown] = useState({ playlists: list.playlists, fresh: NO_KEYS });
  if (known.playlists !== list.playlists)
    setKnown({
      playlists: list.playlists,
      fresh: arrivedKeys(known.playlists.map(keyOf), list.playlists.map(keyOf)),
    });
  // The tab bar's second tap scrolls it to the top, as the other lists.
  useTabScrollToTop(scrollRef, active);

  const renderCell = (index: number) => {
    const playlist = shown[index];
    if (playlist === undefined) return null;
    return (
      <ArrangeableCell
        key={playlist.id}
        index={index}
        cells={cells}
        look={look}
        layout={layout}
        drag={listDrag.drag}
        arrangeable={arrangeable}
        playlist={playlist}
        renderPlaylist={renderPlaylist}
        renderListMenu={renderListMenu}
        handlers={listDrag.handlers}
        landings={listDrag.landings}
        inSight={inSight}
        fresh={known.fresh.has(keyOf(playlist))}
        reduced={reduced}
      />
    );
  };

  return (
    <FindFrame find={find} of="playlists">
      <HeldAnimatedScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ref={scrollRef}
        className="flex-1"
        onLayout={listDrag.onLayout}
        onContentSizeChange={listDrag.onContentSizeChange}
        // Find in Playlists waits above the head until the list is pulled down (unless it's pinned).
        contentOffset={contentOffset}
        contentContainerStyle={{
          paddingHorizontal: grid.margin,
          paddingBottom: bottomInset,
          minHeight: find.minHeight,
        }}
      >
        <View onLayout={listDrag.onHeaderLayout}>
          <FindHead find={find} header={header} lead={lead} of="playlists" />
        </View>
        <View style={{ height: Math.ceil(shown.length / columns) * rowHeight }}>
          {listDrag.indices.map(renderCell)}
        </View>
      </HeldAnimatedScrollView>
    </FindFrame>
  );
});
