import IconDots from "@tabler/icons-react-native/IconDots";
import {
  LegendList,
  type LegendListRef,
  type LegendListProps,
  type LegendListRenderItemProps,
} from "@legendapp/list/react-native";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import {
  Fragment,
  createElement,
  isValidElement,
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import type { ComponentProps, ComponentType, ReactNode, Ref } from "react";
import { useWindowDimensions, View, type LayoutChangeEvent } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  ReduceMotion,
  useReducedMotion,
} from "react-native-reanimated";

import { useLegendListRef } from "@/lib/legendListRef";
import { ListSpine } from "@/catalog/ListSpine";
import { IconButton } from "@/components/IconButton";
import { Text } from "@/components/Text";
import { Press } from "@/motion/Press";
import { DISC_MENU, discHeadHeight, grid, songRowHeight, twoLineRowHeight } from "@/catalog/grid";
import { SpineRow } from "@/library/SpineHead";
import type { Spine } from "@/library/useSpine";
import { heldAnimatedListScroll, heldListScroll } from "@/motion/HeldScrollLock";
import { useRenderCount } from "@/perf/perf";
import { useRenderCost } from "@/lib/renderCost";
import { SELECT_TO_HERE, withSelectToHere } from "@/selection/selectToHere";
import type { useDragSelect } from "@/selection/useDragSelect";
import { useStagedCount } from "@/lib/stagedCount";
import { listMounts, MOTION_MS, ytTrackId, type IndexEntry } from "@wave/core";

import { RowChecksContext } from "./rowChecks";
import { RowInsetContext } from "./rowInset";
import type { SongRowActions } from "./SongRow";
import { useSongRows, type SongRowsOptions } from "./useSongRows";
import { FixedRankLabels } from "./FixedRankLabels";
import { useRowMotion, type RowMotion } from "./useRowMotion";
import { useFingerLift, useTurnTaps } from "./useTurnTaps";
import { useStagedRows, type OpeningRows } from "./stagedRows";
import { useMiniPlayerClearance } from "./miniPlayerClearance";
import type { SongListEntry } from "./songListSources";

export type { SongListSelection } from "./useSongRows";

export type SongListProps<T> = Omit<
  LegendListProps<T>,
  "renderItem" | "getItemType" | "getFixedItemSize" | "recycleItems" | "data" | "keyExtractor"
> &
  SongRowsOptions<T> & {
    readonly ref?: Ref<LegendListRef> | undefined;
    readonly spine?: Spine | undefined;
    /** Only for lists of two-line summaries and loading rows. Read the live page when pooling. */
    readonly hasSummary?: (item: T) => boolean;
    /** Candidate in the exact, unique summary order. Validate against the live motion key. */
    readonly cellIndex?: ((key: string) => number | undefined) | undefined;
    readonly renderSlot?: ((props: LegendListRenderItemProps<T>) => ReactNode) | undefined;
    readonly slotType?: ((item: T) => string) | undefined;
    /** A slot's fixed height (default one row); undefined lets it size itself. */
    readonly slotSize?: ((item: T) => number | undefined) | undefined;
    /**
     * Legend List's Reanimated list, for a UI-thread drag: its `refScrollView`
     * then takes an animated ref (`useRowDrag`).
     */
    readonly animated?: boolean;
    /** A transition on the animated list’s positioned cells, outside the row content. With `motion`, its `moves`. */
    readonly itemLayoutAnimation?: ComponentProps<typeof Animated.View>["layout"];
    /** Follows this order and Find's words: rows then fade, close up and make room as they change. */
    readonly motion?: RowMotion | undefined;
    /** Optional transitions for rows entering or leaving a live ranking. */
    readonly itemEntering?: ComponentProps<typeof Animated.View>["entering"];
    readonly itemExiting?: ComponentProps<typeof Animated.View>["exiting"];
    /**
     * A dragged row's lifted copy, drawn over the list with what `decorateRow` gives its row
     * ([decorated]: its grip, who added it), placed by [style]; its own row stays mounted as a gap.
     */
    readonly lifted?: {
      readonly key: string;
      readonly style: ComponentProps<typeof Animated.View>["style"];
      readonly decorated?: Partial<SongRowActions>;
    } | null;
    /**
     * A pushed screen's list (#1537): its first frame draws the head and a few rows, and the
     * rest of a screen follows a few rows a frame (`useStagedRows`), so the push's motion
     * starts sooner. The footer waits for the last row.
     */
    readonly stagedRows?: boolean;
    /** With `stagedRows`: which rows may come while the screen opens (`useAlbumOpening`). */
    readonly openingRows?: OpeningRows | undefined;
    /**
     * In selection mode, a swipe scrolls and a hold starts drag-select.
     * Each selectable song row also offers TalkBack's "Select to here" then.
     */
    readonly dragSelect?: ReturnType<typeof useDragSelect<T>> | undefined;
  };

/**
 * A disc's head (`discHeadHeight`): "Disc 2 · 46 min" in the body size, primary and medium, read
 * as a heading. With a [menuLabel], a ⋯ button beside it, and a long press on the line, open the
 * disc's menu (#2393).
 */
function DiscHead({
  height,
  title,
  spoken,
  menuLabel,
  onMenu,
}: {
  height: number;
  title: string;
  spoken: string;
  menuLabel: string | undefined;
  onMenu: () => void;
}) {
  const line = (
    <Text variant="body" weight={500} numberOfLines={1}>
      {title}
    </Text>
  );
  if (menuLabel === undefined)
    return (
      <View className="justify-end" style={{ height }}>
        <View
          className="justify-center"
          style={{ minHeight: DISC_MENU }}
          accessibilityRole="header"
          accessibilityLabel={spoken}
        >
          {line}
        </View>
      </View>
    );
  return (
    <View className="flex-row items-end" style={{ height }}>
      <Press
        className="flex-1 justify-center"
        style={{ minHeight: DISC_MENU }}
        accessibilityRole="header"
        accessibilityLabel={spoken}
        onLongPress={onMenu}
        motion="none"
      >
        {line}
      </Press>
      <IconButton
        icon={IconDots}
        label={menuLabel}
        tone="secondary"
        size={DISC_MENU}
        opensMenu
        onPress={onMenu}
        onLongPress={onMenu}
      />
    </View>
  );
}

/** Search's lead song (#2372): larger text grows past its cover, so the row sizes itself. */
const isLead = (entry: SongListEntry): boolean => entry.state?.leading?.kind === "lead";

// Create the extractor and its metadata together, outside the compiled component.
// A callback already held by LegendList must keep the descriptor it was given.
function summaryKey<T>(
  listKey: (item: T, index: number) => string,
  epoch: (key: string) => string,
  height: number,
  data: readonly T[],
  cellIndex: SongListProps<T>["cellIndex"],
) {
  const waveViewport = cellIndex && {
    data,
    height,
    epoch,
    get(key: string) {
      const index = cellIndex(key);
      if (index === undefined || index < 0 || index >= data.length) return undefined;
      return listKey(data[index]!, index) === key ? index : undefined;
    },
  };
  return Object.assign((item: T, index: number) => listKey(item, index), {
    waveEpoch: epoch,
    waveHeight: height,
    waveViewport,
  });
}

/** The list owns subscriptions. Recycled leaves receive primitive display props and stable actions. */
export function SongList<T>({
  ref,
  data: ordered,
  hasSummary,
  cellIndex,
  rowLookup,
  keyExtractor,
  song,
  context,
  onPlay,
  onMenu,
  onSongSwipe,
  onSongRemove,
  selection,
  rowActions,
  onRowAction,
  decorateRow,
  spine,
  renderSlot,
  slotType,
  slotSize,
  animated = false,
  itemLayoutAnimation,
  itemEntering,
  itemExiting,
  motion,
  lifted,
  extraData,
  stagedRows = false,
  openingRows,
  dragSelect,
  ListHeaderComponent,
  ListFooterComponent,
  ...list
}: SongListProps<T>) {
  useRenderCount("SongList");
  // Its own renders (the staged rows growing to the whole list, Legend List sizing every row)
  // come from its state, not its screen's: named here, they were "untimed components" (#2399).
  useRenderCost("SongList");
  const { height: windowHeight, fontScale } = useWindowDimensions();
  const listRef = useLegendListRef(ref);
  const clearance = useMiniPlayerClearance(listRef, list);
  const finger = useFingerLift();
  const {
    rows: data,
    wrap,
    slide,
    turned,
    inSight,
    whenSettled,
    sorted,
  } = useRowMotion(ordered, keyExtractor, motion, finger);
  const given = useStagedRows(data, stagedRows, windowHeight, fontScale, openingRows);
  const followTurns = dragSelect?.followTurns;
  useLayoutEffect(() => followTurns?.(inSight), [followTurns, inSight]);
  const selecting = selection?.selecting === true;
  // TalkBack's drag-select: "Select to here" on each row the list can check, while selecting.
  const selectToLabel =
    dragSelect !== undefined && selecting ? dragSelect.selectToLabel : undefined;
  const checkable = selection?.checkable;
  const listedActions = useMemo(
    () =>
      selectToLabel === undefined
        ? rowActions
        : (item: T, index: number) =>
            withSelectToHere(
              rowActions?.(item, index) ?? [],
              checkable?.(item) === false ? undefined : selectToLabel,
            ),
    [rowActions, selectToLabel, checkable],
  );
  const selectTo = dragSelect?.selectTo;
  // Read apart from the hook's result: the lint takes every member of an object holding a ref for a ref.
  const frameRef = dragSelect?.frameRef;
  const onFrameLayout = dragSelect?.onLayout;
  const onListedAction = useMemo(
    () =>
      selectTo === undefined
        ? onRowAction
        : (item: T, name: string) =>
            name === SELECT_TO_HERE ? selectTo(item) : onRowAction?.(item, name),
    [onRowAction, selectTo],
  );
  const rows = useSongRows({
    rowLookup: data === ordered ? rowLookup : undefined,
    data,
    keyExtractor,
    song,
    context,
    onPlay,
    onMenu,
    onSongSwipe,
    onSongRemove,
    selection,
    rowActions: listedActions,
    onRowAction: onListedAction,
    decorateRow,
  });
  const { render, still, model, press, tapKey, menu, checks } = rows;
  const taps = useTurnTaps({
    list: listRef,
    data: given,
    keyOf: tapKey,
    // A decorated row may hold a button at its end, which is no tap on its song.
    end: decorateRow === undefined ? 0 : grid.margin + grid.upNextTrailing,
    inSight,
    finger,
    onTap: press,
  });
  const touches = motion === undefined ? undefined : taps.touches;
  const onDragHeader = dragSelect?.onHeaderLayout;
  const onTapHeader = taps.onHeaderLayout;
  const onHeaderLayout = useCallback(
    (event: LayoutChangeEvent) => {
      onDragHeader?.(event);
      onTapHeader(event);
    },
    [onDragHeader, onTapHeader],
  );
  const jump = spine?.onJump;
  const onJump = useCallback(
    (entry: IndexEntry, landed?: () => void) => jump?.(entry, landed, whenSettled),
    [jump, whenSettled],
  );
  const inset = spine?.show ? spine.rowInset : 0;
  const placed = useCallback(
    (props: LegendListRenderItemProps<T>) => {
      const { item, index } = props;
      const entry = song(item);
      if (entry === null) return renderSlot?.(props) ?? null;
      if (entry.source.kind === "discHeader") {
        const key = keyExtractor(item, index);
        const shown = model.row(entry.source, {}, key);
        // The menu does nothing while selecting, so neither its button nor its long press shows.
        const menuLabel = selecting ? undefined : entry.source.menuLabel;
        return (
          <DiscHead
            height={discHeadHeight(index, fontScale)}
            title={shown.title}
            spoken={shown.accessibilityLabel}
            menuLabel={menuLabel}
            onMenu={() => menu(key)}
          />
        );
      }
      return render(item, index);
    },
    [song, renderSlot, model, keyExtractor, render, menu, fontScale, selecting],
  );
  const row = useCallback(
    (props: LegendListRenderItemProps<T>) => {
      const { item, index } = props;
      const content = wrap(placed(props), keyExtractor(item, index), song(item) !== null);
      return (
        <SpineRow inset={inset}>
          {itemEntering !== undefined || itemExiting !== undefined ? (
            <Animated.View entering={itemEntering} exiting={itemExiting}>
              {content}
            </Animated.View>
          ) : (
            content
          )}
        </SpineRow>
      );
    },
    [placed, wrap, keyExtractor, song, inset, itemEntering, itemExiting],
  );
  // Legend List draws a mounted row again only when its item or this changes, and a disc's head and
  // what a list wraps its rows in (`decorateRow`) are as tall as the text makes them (#2755).
  const state = useMemo(
    () => ({ rows: rows.state, extraData, fontScale }),
    [rows.state, extraData, fontScale],
  );
  // Same props: the Reanimated list only drives its scroll view from the UI thread.
  // Its rows slide only in that list, so one with a motion is given it too (#3358).
  const slides = animated || motion !== undefined || itemLayoutAnimation !== undefined;
  const List = (slides ? AnimatedLegendList : LegendList) as typeof LegendList;
  // An album download replaces a stream with a Library track. Keep its physical cell
  // while selection, playback and menus immediately use the new track's key.
  const albumCellKey = useCallback(
    (item: T, index: number) => {
      const entry = song(item);
      if (entry?.source.kind === "library" && entry.state?.leading?.kind === "trackNumber") {
        const track = entry.source.song;
        if ("videoId" in track && typeof track.videoId === "string" && track.videoId)
          return ytTrackId(track.videoId);
      }
      return keyExtractor(item, index);
    },
    [keyExtractor, song],
  );
  const album = context.kind === "album" || context.kind === "ytAlbum";
  // A song is another row in another order (`useOrderFade`); the slots among them stay.
  const listKey = useCallback(
    (item: T, index: number) => {
      if (hasSummary) return turned(keyExtractor(item, index));
      const key = (album ? albumCellKey : keyExtractor)(item, index);
      return song(item) === null ? key : turned(key);
    },
    [album, albumCellKey, hasSummary, keyExtractor, song, turned],
  );
  const { alwaysRender } = list;
  const kept = useMemo(
    () => alwaysRender?.keys && { ...alwaysRender, keys: alwaysRender.keys.map(turned) },
    [alwaysRender, turned],
  );
  const rowHeight = twoLineRowHeight(fontScale);
  const visibleCellIndex = given === ordered && data === ordered ? cellIndex : undefined;
  const viewportKey = useMemo(
    () => (hasSummary ? summaryKey(listKey, turned, rowHeight, given, visibleCellIndex) : listKey),
    [given, hasSummary, listKey, rowHeight, turned, visibleCellIndex],
  );
  const listView = (
    <List
      // It stops scrolling while a long-pressed finger is held, in its scroll view (#1560).
      renderScrollComponent={slides ? heldAnimatedListScroll : heldListScroll}
      {...list}
      {...clearance}
      alwaysRender={kept ?? alwaysRender}
      ref={listRef}
      data={given}
      // Holding a song in its place is for rows that change by themselves. A chosen order starts
      // where the list stands.
      maintainVisibleContentPosition={sorted ? undefined : list.maintainVisibleContentPosition}
      ListHeaderComponent={
        (dragSelect === undefined && motion === undefined) || ListHeaderComponent == null ? (
          ListHeaderComponent
        ) : (
          // Drag-select, and a tap as the order turns, find the rows in sight below the header.
          <View onLayout={onHeaderLayout}>
            {isValidElement(ListHeaderComponent) ? (
              ListHeaderComponent
            ) : (
              <HeaderOf component={ListHeaderComponent} />
            )}
          </View>
        )
      }
      ListFooterComponent={given === data ? ListFooterComponent : null}
      keyExtractor={viewportKey}
      renderItem={row}
      extraData={state}
      recycleItems
      {...(slides ? { itemLayoutAnimation: slide ?? itemLayoutAnimation } : {})}
      estimatedItemSize={rowHeight}
      getItemType={(item) => {
        if (hasSummary) return hasSummary(item) ? "librarySong" : "loadingRow";
        const entry = song(item);
        if (entry === null) return `slot:${slotType?.(item) ?? "custom"}`;
        if (isLead(entry)) return "leadSong";
        // A one-line row recycles only into another, so a recycled row keeps its height.
        const { recycleType, oneLine } = model.shape(entry.source, entry.state);
        if (oneLine) return "album:oneLine";
        // A resolved entry keeps its playlist slot even though its source changes.
        if (
          context.kind === "playlist" &&
          (recycleType === "unavailableEntry" ||
            recycleType === "librarySong" ||
            recycleType === "ytSong")
        )
          return "playlist:entry";
        return recycleType;
      }}
      getFixedItemSize={(item, index) => {
        if (hasSummary) return rowHeight;
        const entry = song(item);
        return entry === null
          ? slotSize === undefined
            ? twoLineRowHeight(fontScale)
            : slotSize(item)
          : entry.source.kind === "discHeader"
            ? discHeadHeight(index, fontScale)
            : isLead(entry)
              ? undefined
              : songRowHeight(model.shape(entry.source, entry.state).oneLine, fontScale);
      }}
    />
  );
  return (
    <RowChecksContext value={checks}>
      <RowInsetContext value={inset}>
        {dragSelect === undefined ? (
          <View className="flex-1" collapsable={false} {...touches}>
            {listView}
          </View>
        ) : (
          <GestureDetector gesture={dragSelect.gesture}>
            <View
              ref={frameRef}
              className="flex-1"
              collapsable={false}
              onLayout={onFrameLayout}
              {...touches}
            >
              {listView}
            </View>
          </GestureDetector>
        )}
      </RowInsetContext>
      <ListSpine spine={spine && { ...spine, onJump }} />
      {lifted != null && (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute left-0 right-0 top-0"
          style={lifted.style}
        >
          {still(lifted.key, lifted.decorated)}
        </Animated.View>
      )}
    </RowChecksContext>
  );
}

/** A list header given as a component rather than an element. */
function HeaderOf({ component }: { component: ComponentType }) {
  return createElement(component);
}

/** How many of a song preview's rows mount in one frame: a row of Home's Favorites takes about 15 ms on the emulator. */
const SONG_PREVIEW_PER_FRAME = 3;

/**
 * A short, capped run of song rows (Home's shelves, Stats' top songs, an
 * artist's Most played), not virtualised: the same rows, subscriptions and
 * handlers as the song list. Its See all uses `SongList`. Its rows mount
 * `SONG_PREVIEW_PER_FRAME` a frame (#1440), so a screen's first frame doesn't
 * pay for every row of every preview at once.
 */
export function SongPreview<T>(
  props: SongRowsOptions<T> & {
    /** A filter switched on an already visible screen should fill its reserved rows at once. */
    immediate?: boolean | undefined;
    /**
     * Matching rows move between their positions when a live ranking changes. "later" keeps the
     * rows it opens with still, however many frames they take to mount.
     */
    animateChanges?: boolean | "later" | undefined;
    /** Rank identities move under labels that stay attached to their visible positions. */
    fixedRankLabels?: boolean | undefined;
  },
) {
  const { render } = useSongRows(props);
  const reduceMotion = useReducedMotion();
  const count = props.data.length;
  const [opening] = useState(() =>
    props.animateChanges === "later" ? new Set(props.data.map(props.keyExtractor)) : undefined,
  );
  const shown = useStagedCount(
    props.immediate
      ? [count]
      : listMounts({ count, perFrame: SONG_PREVIEW_PER_FRAME, screen: count }),
  );
  const { selection } = props;
  const checkableAt = (index: number): boolean =>
    selection?.selecting === true && selection.checkable?.(props.data[index]!) !== false;
  return (
    <View>
      {props.data.slice(0, shown).map((item, index) => (
        <Fragment key={props.keyExtractor(item, index)}>
          {props.animateChanges ? (
            <Animated.View
              layout={
                reduceMotion
                  ? undefined
                  : LinearTransition.duration(MOTION_MS.tabSwitch).reduceMotion(ReduceMotion.System)
              }
              entering={
                reduceMotion || opening?.has(props.keyExtractor(item, index))
                  ? undefined
                  : FadeIn.duration(MOTION_MS.tabSwitch).reduceMotion(ReduceMotion.System)
              }
              exiting={
                reduceMotion
                  ? undefined
                  : FadeOut.duration(MOTION_MS.tabSwitch).reduceMotion(ReduceMotion.System)
              }
            >
              {render(item, index)}
            </Animated.View>
          ) : (
            render(item, index)
          )}
        </Fragment>
      ))}
      {props.fixedRankLabels && (
        <FixedRankLabels count={Math.min(shown, count)} checkable={checkableAt} />
      )}
    </View>
  );
}
