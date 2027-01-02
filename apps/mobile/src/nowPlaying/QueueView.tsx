import { rowIcon } from "@/components/rowIcon";
import { easeOutExpo } from "@/motion/easeOutExpo";
import {
  layoutDuration,
  motionDuration,
  timingConfig,
  useReducedMotion,
} from "@/motion/motionDuration";
import { countInteraction } from "@/lib/interactionCounts";
import { useLegendListRef } from "@/lib/legendListRef";
import { useRenderCost } from "@/lib/renderCost";
import { useQueueAdders } from "@/collaboration/queueAdders";
import { useStagedCount } from "@/lib/stagedCount";
import { useStoreSelector } from "@/lib/storeSelector";
import { useLocalisation } from "@/localisation/localisation";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import IconArrowDown from "@tabler/icons-react-native/IconArrowDown";
import IconArrowUp from "@tabler/icons-react-native/IconArrowUp";
import IconMenu2 from "@tabler/icons-react-native/IconMenu2";
import IconRepeat from "@tabler/icons-react-native/IconRepeat";
import IconRepeatOnce from "@tabler/icons-react-native/IconRepeatOnce";
import IconX from "@tabler/icons-react-native/IconX";
import {
  MAGIC_QUEUE_CONTEXT,
  MOTION_MS,
  addedByYou,
  currentEntry,
  followQueueLabel,
  parseTrackId,
  listMounts,
  queuePlaylistPlace,
  queueHistory,
  upNext,
  upNextMove,
  withPendingMoves,
  type PendingMove,
  type PlaylistPlace,
  type EntryAdder,
  type QueueEntry,
  type QueueState,
  type RepeatMode,
  type SongListRowSource,
  type Catalogue,
  ICON,
} from "@wave/core";
import {
  createContext,
  memo,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  lazy,
  Suspense,
  type ComponentRef,
} from "react";
import { View, useWindowDimensions } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, {
  type EntryAnimationsValues,
  scrollTo,
  withTiming,
  type LayoutAnimationFunction,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { CatalogLine, SectionHead, SECTION_HEAD } from "@/catalog/CatalogLine";
import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";
import { chrome } from "@/chrome/chrome";
import { Text } from "@/components/Text";
import { songsWithIds } from "@/library/sectionSongs";
import {
  tracksTarget,
  type ActionItems,
  type LibraryTrackItem,
  type TrackItem,
} from "@/playback/actionTargets";
import { songMenuTarget } from "@/playback/songMenuTarget";
import { useIsSelecting } from "@/selection/selection";
import { useListSelection } from "@/selection/useListSelection";
import { TextButton } from "@/components/TextButton";
import type { SongRow as LibrarySong } from "@wave/client";
import { Hairline } from "@/catalog/Hairline";
import { TrackSkeletons } from "@/catalog/Skeletons";
import { RecommendationsFailed } from "@/components/RecommendationsFailed";
import { useMissingSongs } from "@/library/hooks";
import { IconButton } from "@/components/IconButton";
import { FLOATING_PILL_ROOM, FloatingPillLook } from "@/components/FloatingPill";
import { MotionSlot, enterContent, leaveContent } from "@/motion/MotionSlot";
import { MotionGlyph } from "@/motion/MotionGlyph";
import { MotionMark, usePresence } from "@/motion/MotionPresence";
import { useCoveredOrder } from "@/motion/useCoveredOrder";
import { listPicture } from "@/motion/listPicture";
import { MotionSwap } from "@/motion/MotionSwap";
import { OrderRow } from "@/motion/OrderRow";
import type { SeatOffset } from "@/motion/rowSeat";
import { rowTransition } from "@/motion/rowTransition";
import { SeatedRow } from "@/motion/SeatedRow";
import { usePerfVisible, useRenderCount } from "@/perf/perf";
import {
  clearAddedByYou,
  clearUpNext,
  cycleRepeat,
  moveQueueEntry,
  playQueueEntry,
  removeQueueEntries,
  toggleShuffle,
} from "@/playback/actions";
import { openQueuedSongActions } from "@/playback/ActionsMenu";
import { askedShuffle } from "@/playback/askedShuffle";
import {
  useQueueContext,
  useQueueRepeat,
  useQueueShuffle,
  useUpNextReshuffles,
} from "@/playback/hooks";
import {
  retryMagicBatch,
  useMagicBatchEmptySeed,
  useMagicBatchFailed,
  useMagicBatchLoading,
  useMagicQueueFootnote,
  useMagicQueueLabel,
  useMagicQueueLibraryOnly,
} from "@/playback/MagicQueue";
import { magicOpeningStatus, type MagicOpeningStatus } from "@/playback/magicOpeningStatus";
import { magicSession } from "@/playback/magicSessionStore";
import { MagicOpeningLine, magicLineHeight } from "./MagicOpeningLine";
import { holdNoSong } from "@/overlay/heldSong";
import { queueState } from "@/playback/Queue";
import type { PlaybackState } from "@/playback/Player";
import type { QueueTrack } from "@/playback/queueTracks";
import { SongRow } from "@/songs/SongRow";
import { useParty, type PartyRequestShown } from "@/party/party";
import { createSongListModel, type SongRowPresentation } from "@/songs/songListModel";
import { useThemeColor } from "@/theme/useThemeColor";

import { Background, type GroundColors } from "./Background";
import { useQueueTracks } from "./hooks";
import { useShuffleControl } from "./ShuffleMenu";
import { TrackHeader } from "./TrackHeader";
import { useDraggedRow, useRowDrag, type DragRows } from "@/catalog/rowDrag";
import { backToCurrentSong, queueHead, upNextEndSpace, upNextScroll } from "./upNextScroll";
import { HeldQueueList, queueListScroll, type HeldTouch } from "./HeldQueueList";
import { makeQueueHold, type QueueHold } from "./queueHold";
import { useQueueChanges } from "./queueChanges";
import { queueRowAt, queueRowPart } from "./queueTouch";
import { useRequestLanding } from "./useRequestLanding";

const RowMenu2 = rowIcon(IconMenu2);
const RowX = rowIcon(IconX);

/** A party's Requests section loads only once a request waits (#48). */
const PartyRequestsSection = lazy(() =>
  import("@/party/PartyRequests").then((module) => ({ default: module.PartyRequestsSection })),
);

/** The Queue's Requests section's height for [waiting] requests: its head and a row each. */
const partyRequestsHeight = (waiting: number, height: number): number =>
  waiting === 0 ? 0 : SECTION_HEAD + waiting * height;

/** What the repeat toggles say for [mode], in [strings]' language. */
export const repeatLabel = (mode: RepeatMode, strings: Catalogue): string =>
  mode === "one" ? strings.playbackText.repeatOne : strings.playbackText.repeat;

/**
 * The top of the Queue view, pinned over its list: what's playing (small).
 * Sits in the sheet's drag-to-dismiss area.
 */
export function QueueHeader({
  item,
  onShowPlayer,
  visible,
}: {
  item: NonNullable<PlaybackState["item"]>;
  onShowPlayer: () => void;
  visible: boolean;
}) {
  const { strings } = useLocalisation();
  const queue = { shuffle: useQueueShuffle(), repeat: useQueueRepeat() };
  const shuffle = useShuffleControl();
  return (
    <View>
      <TrackHeader
        item={item}
        onShowPlayer={onShowPlayer}
        showsAdder
        turns
        visible={visible}
        trailing={
          <View className="flex-row">
            <IconButton
              icon={shuffle.icon}
              size={48}
              tone={queue.shuffle ? "accent" : "secondary"}
              label={shuffle.label}
              accessibilityRole="switch"
              accessibilityState={{ checked: queue.shuffle }}
              accessibilityHint={shuffle.accessibilityHint}
              onPress={toggleShuffle}
              onLongPress={shuffle.onLongPress}
              renderIcon={(color) => (
                <MotionGlyph
                  icon={shuffle.icon}
                  size={ICON.button.size}
                  color={color}
                  // Its ink turns in the tap's own commit: a fade waits for Android to mount it and
                  // then for frames, which the list's work can take from it (#3358).
                  swapKey="shuffle"
                  strokeWidth={ICON.button.stroke}
                />
              )}
            />
            <IconButton
              icon={queue.repeat === "one" ? IconRepeatOnce : IconRepeat}
              size={48}
              tone={queue.repeat !== "off" ? "accent" : "secondary"}
              label={repeatLabel(queue.repeat, strings)}
              accessibilityRole="switch"
              accessibilityState={{ checked: queue.repeat !== "off" }}
              onPress={cycleRepeat}
              renderIcon={(color) => (
                <MotionGlyph
                  icon={queue.repeat === "one" ? IconRepeatOnce : IconRepeat}
                  size={ICON.button.size}
                  color={color}
                  strokeWidth={ICON.button.stroke}
                />
              )}
            />
          </View>
        }
      />
      <Hairline />
    </View>
  );
}

/** Up Next's Clear sits on the heading's line; its touch area reaches the bar's height. */
const CLEAR_LOOK = { minHeight: 0, minWidth: 0 } as const;
const CLEAR_SLOP = { top: CELL * 2, bottom: CELL, left: CELL, right: CELL } as const;

/** A head's gap to its rows. */
const HEAD_GAP = CELL;
/**
 * The sticky bar's height: a hairline and the Up Next heading, as tall as History's label head
 * (`SECTION_HEAD`: 40dp between sections, the catalog line, 8dp over its rows, #1958).
 */
const BAR = SECTION_HEAD;
/**
 * Song rows Up Next adds a frame as it first mounts (#1488): a screenful in one task blocked JS
 * for over 100 ms as the Queue showed.
 */
const UP_NEXT_PER_FRAME = 4;
/** Legend List's default draw distance below the screen, which it fills with rows too. */
const DRAW_DISTANCE = 250;

/** Where the sticky bar's slice of the Now Playing ground sits. */
type Ground = {
  /** The list's top on the sheet, where the bar sticks. */
  readonly top: SharedValue<number>;
  readonly heads: Heads;
};

/** What says where the headings stand (`QueueHeads`): the list's scroll and their offsets in it. */
type Heads = {
  readonly scroll: SharedValue<number>;
  readonly first: SharedValue<number>;
  readonly second: SharedValue<number | null>;
  /** How far a drag moves the second heading aside. */
  readonly aside: SeatOffset;
  /** Residual travel of sticky headers, which Legend positions separately from its rows. */
  readonly travel: SharedValue<number>;
};

/** Which of Up Next's headings a bar is: the one it opens with, or the one under "Added by you". */
type BarPlace = "first" | "second";

/** Where the heading at [place] stands now, on the UI thread. */
const placeOnList = (place: BarPlace, { scroll, first, second, aside }: Heads) => {
  "worklet";
  return queueHead(place, {
    scroll: scroll.get(),
    height: BAR,
    first: first.get(),
    second: second.get(),
    shift: aside.offset.get() - aside.rest.get(),
  });
};

/**
 * The sticky bar's ground, handed down to it past the list: Legend List draws
 * a row again only when its item or `extraData` changes, so a prop through
 * `renderItem` kept the colours the bar was first drawn with, an earlier
 * song's, once the song changed (#732).
 */
const BarGroundContext = createContext<Ground | null>(null);

/**
 * The ground's colours (`useBackgroundColors`), past the list too: every turn to the Queue and every
 * new cover changes them, and only the bars' slices draw them (#3451).
 */
const GroundColoursContext = createContext<GroundColors | null>(null);

function GroundSlice() {
  return <Background colors={use(GroundColoursContext)!} />;
}

/**
 * The ground behind the sticky bar while it sticks: the sheet's gradient
 * where the bar sits, so the rows scrolling under it don't show through.
 * Elsewhere nothing passes under the bar, which shows the sheet's own.
 */
function BarGround({ place, ground }: { place: BarPlace; ground: Ground }) {
  const { top, heads } = ground;
  const { height } = useWindowDimensions();
  const style = useAnimatedStyle(() => {
    const { first, second, scroll, aside } = heads;
    const start =
      place === "first" ? first.get() : (second.get() ?? 0) + aside.offset.get() - aside.rest.get();
    return {
      opacity: scroll.get() > start ? 1 : 0,
      transform: [{ translateY: -top.get() - placeOnList(place, heads).top }],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      className="absolute left-0 right-0 top-0"
      style={[{ height }, style]}
    >
      <GroundSlice />
    </Animated.View>
  );
}

/**
 * One of the Queue list's sticky bars: a heading of Up Next, its [count], and Clear while there
 * are songs under it and nothing in Now Playing is selected. "Added by you" ([added]) is over the
 * songs the owner lined up that come next (Core's `addedByYou`), and its Clear takes those out.
 * The other ("Magic Queue · from <seed>" over a Magic Queue, "Up next · from <section>" over one
 * Home's New from Artists You Follow played) is over the rest, and its Clear is Core's
 * `clearUpNext`. The first one, at the start of Up Next, sticks until the second takes its place.
 */
function UpNextBar({ place, added, count }: { place: BarPlace; added: boolean; count: number }) {
  const { strings } = useLocalisation();
  const ground = use(BarGroundContext)!;
  const { heads } = ground;
  const selecting = useIsSelecting("nowPlaying");
  const context = useQueueContext();
  const magic = useMagicQueueLabel();
  const text = strings.playbackText;
  const label = added
    ? text.addedByYou
    : (magic ?? followQueueLabel(context, strings) ?? text.upNext);
  const style = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: placeOnList(place, heads).offset + heads.travel.get(),
      },
    ],
  }));
  return (
    <Animated.View className="overflow-hidden" style={[{ height: BAR }, style]}>
      <BarGround place={place} ground={ground} />
      <Hairline />
      <View
        className="flex-1 flex-row items-end justify-between"
        style={{ paddingBottom: HEAD_GAP, columnGap: CELL }}
      >
        <MotionSwap swapKey={label} style={{ flexShrink: 1 }}>
          <CatalogLine header className="shrink">
            {label}
          </CatalogLine>
        </MotionSwap>
        <MotionSwap
          swapKey={count === 0 ? undefined : selecting ? "count" : "count and Clear"}
          align="end"
        >
          {count > 0 && (
            <View className="flex-row items-end" style={{ gap: CELL * 2 }}>
              <MotionSwap swapKey={text.songCount(count)} align="end">
                <Text variant="subheadline" tone="secondary" tabular>
                  {text.songCount(count)}
                </Text>
              </MotionSwap>
              {!selecting && (
                <TextButton
                  label={text.clear}
                  tone="secondary"
                  accessibilityLabel={added ? text.clearAddedByYou : text.clearUpNext}
                  onPress={() => void (added ? clearAddedByYou() : clearUpNext())}
                  hitSlop={CLEAR_SLOP}
                  style={CLEAR_LOOK}
                />
              )}
            </View>
          )}
        </MotionSwap>
      </View>
    </Animated.View>
  );
}

/** A queue entry's row, as the song row shows it: no star, length or playing mark. */
const queueSource = (
  entry: QueueEntry,
  track: QueueTrack | undefined,
  missingIds: ReadonlySet<string>,
  history: boolean,
  adder?: EntryAdder,
): SongListRowSource => ({
  kind: "queue",
  entry: { key: entry.key, trackId: entry.trackId },
  track,
  missing: missingIds.has(entry.trackId),
  history,
  // A Jam's song says whose orbits it came from; a collaborative playlist's, who added it.
  ...(adder === undefined
    ? {}
    : adder.orbits !== undefined
      ? { fromOrbits: adder.orbits }
      : adder.requested
        ? { requestedBy: adder.name }
        : { addedBy: adder.name }),
});

/**
 * Screen-reader actions Queue rows offer in [strings]' language: an Up Next
 * row's, one list per place it can move to, and a History row's. Built once
 * per language, so rows keep the same lists.
 */
const rowActionsByLanguage = new WeakMap<Catalogue, ReturnType<typeof buildRowActions>>();
const buildRowActions = ({ playbackText: text }: Catalogue) => {
  const songActions = { name: "longpress", label: text.songActions };
  return {
    upNext: new Map(
      [false, true].flatMap((up) =>
        [false, true].map((down) => [
          `${up}:${down}`,
          [
            songActions,
            { name: "remove", label: text.removeFromUpNext },
            ...(up ? [{ name: "moveUp", label: text.moveUp }] : []),
            ...(down ? [{ name: "moveDown", label: text.moveDown }] : []),
          ],
        ]),
      ),
    ),
    history: [songActions],
  };
};
const rowActions = (strings: Catalogue) => {
  let actions = rowActionsByLanguage.get(strings);
  if (actions === undefined) {
    actions = buildRowActions(strings);
    rowActionsByLanguage.set(strings, actions);
  }
  return actions;
};

/** What a Queue row's keyed handlers act on: the entries on screen. */
type QueueRowActions = {
  /** A finger came down on the row, or on its X. */
  readonly onTouched: (key: string) => void;
  readonly onPress: (key: string) => void;
  readonly onLongPress: (key: string) => void;
  /** The X. */
  readonly onRemove: (key: string) => void;
  /** A screen reader's action. */
  readonly onAction: (key: string, name: string) => void;
};

type RowProps = {
  shown: SongRowPresentation;
  /**
   * Its place in Up Next as it mounts or renders. A song played or removed moves every row
   * after it; the drag moves them on the UI thread (`placeRow`), so a new index alone
   * doesn't render a row again (#1441).
   */
  index: number;
  /** Removing it says the song's title. */
  title: string;
  /** Its place can move up or down: not first, not last. */
  up: boolean;
  down: boolean;
  /** The row being dragged, or landing from a request, leaves a gap for the copy that moves. */
  lifted: boolean;
  drag: DragRows;
  actions: QueueRowActions;
  /** Up Next or History is selecting: no X, no grip, no screen-reader moves on any row. */
  selecting: boolean;
  /** Who added it, while the queue plays a collaborative playlist (whose orbit, in a Jam); else undefined. */
  adder: EntryAdder | undefined;
  /** The queue plays a collaborative playlist or a Jam: the row keeps its adder cell, someone in it or not. */
  reservesAdder: boolean;
};

/** Two Up Next rows show the same, whatever their index (`RowProps.index`). */
function sameUpNextRow(before: RowProps, after: RowProps): boolean {
  return (
    before.shown === after.shown &&
    before.title === after.title &&
    before.up === after.up &&
    before.down === after.down &&
    before.lifted === after.lifted &&
    before.drag === after.drag &&
    before.actions === after.actions &&
    before.selecting === after.selecting &&
    before.adder === after.adder &&
    before.reservesAdder === after.reservesAdder
  );
}

/**
 * Up Next's song row with its remove button and drag handle; while Up Next
 * is selecting, its check instead (`shown.selecting`), and a tap toggles it. While either list
 * selects (`selecting`), it has no X, grip or screen-reader moves. Memoized:
 * Legend List renders every visible row again when the queue's tracks change
 * (a batch of covers landing) or it grows, or a song plays, and only the rows
 * whose song, title, first or last place, or drag changed need to; a new index
 * alone reaches the row through its drag (`sameUpNextRow`).
 */
const UpNextRow = memo(function UpNextRow({
  shown,
  index,
  title,
  up,
  down,
  lifted,
  drag,
  actions,
  selecting,
  adder,
  reservesAdder,
}: RowProps) {
  const { strings } = useLocalisation();
  useRenderCount("UpNextRow");
  const secondary = useThemeColor("secondary");
  const key = shown.rowKey;
  const { pan, style, seat } = useDraggedRow(drag, key, index);
  const end = usePresence(key, !selecting);
  const buttons = useMemo(
    () => (
      <View className="flex-row">
        <IconButton
          icon={RowX}
          iconSize={ICON.small.size}
          strokeWidth={ICON.small.stroke}
          size={grid.upNextCell}
          tone="secondary"
          label={strings.playbackText.removeValueFromUpNext(title)}
          onTouchStart={() => actions.onTouched(key)}
          onPress={() => actions.onRemove(key)}
        />
        <GestureDetector gesture={pan}>
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="items-center justify-center"
            style={{ width: grid.upNextCell, height: grid.upNextCell }}
          >
            <RowMenu2 size={ICON.small.size} color={secondary} strokeWidth={ICON.small.stroke} />
          </View>
        </GestureDetector>
      </View>
    ),
    [title, key, pan, secondary, strings, actions],
  );
  return (
    <SeatedRow seat={seat} style={[{ height: drag.rowHeight, opacity: lifted ? 0 : 1 }, style]}>
      <SongRow
        {...shown}
        onTouched={actions.onTouched}
        onPress={actions.onPress}
        onLongPress={actions.onLongPress}
        // Either list selecting: no X, no grip, no screen-reader moves.
        extraActions={selecting ? undefined : rowActions(strings).upNext.get(`${up}:${down}`)}
        onExtraAction={actions.onAction}
        accessibilityHint={
          selecting ? undefined : strings.playbackText.playsThisSongNowLongPressForSongActions
        }
        // Null, not left out, once they have gone: the row then keeps its shape and its views.
        accessory={
          end ? (
            <MotionMark at={end} space={grid.upNextTrailing}>
              {buttons}
            </MotionMark>
          ) : null
        }
        accessoryWidth={selecting ? 0 : undefined}
        addedByInitial={adder?.initial}
        addedByPhotoUrl={adder?.photoUrl}
        addedByMore={adder?.more}
        reservesAddedBy={reservesAdder}
      />
    </SeatedRow>
  );
}, sameUpNextRow);

/** What a lifted row leaves in place of its X and handle, so its title is its own row's. */
const LIFTED_END = <View style={{ width: grid.upNextTrailing }} />;

/**
 * A History row: an Up Next row's song, its cover and title faded, with no X
 * and no drag handle. A tap jumps back to it; a long press opens the song's menu. While
 * History is selecting, its check instead (`shown.selecting`), and a tap toggles it. While
 * either list selects (`selecting`), it has no screen-reader moves.
 */
const HistoryRow = memo(function HistoryRow({
  shown,
  actions,
  selecting,
}: {
  shown: SongRowPresentation;
  actions: QueueRowActions;
  selecting: boolean;
}) {
  const { strings } = useLocalisation();
  useRenderCount("HistoryRow");
  return (
    <SongRow
      {...shown}
      onTouched={actions.onTouched}
      onPress={actions.onPress}
      onLongPress={actions.onLongPress}
      // Either list selecting: no screen-reader moves.
      extraActions={selecting ? undefined : rowActions(strings).history}
      onExtraAction={actions.onAction}
      accessibilityHint={
        selecting ? undefined : strings.playbackText.playsThisSongAgainLongPressForSongActions
      }
    />
  );
});

/**
 * Library song rows read for the checked entries, by id: null once the read settled without
 * the row (the song is gone, or the read failed). None read outside selection mode.
 */
type LibraryRows = ReadonlyMap<number, LibrarySong | null>;
const NO_LIBRARY_ROWS: LibraryRows = new Map();

/** A queue entry's key, which the selection checks. */
const entryKey = (entry: QueueEntry): string => entry.key;

/** What a Queue list knows of a checked entry beyond its song, for the actions it offers. */
type QueueItemFacts = Pick<LibraryTrackItem, "queueKey" | "playlistItem">;

/**
 * The playlist entry a queued song plays when it came from the playlist playing (Core's
 * `queuePlaylistPlace`): its menu and the bar then offer Remove from Playlist, for that entry.
 */
const playlistItemOf = (entry: QueueEntry): PlaylistPlace | undefined =>
  queuePlaylistPlace(queueState.get(), entry.key) ?? undefined;

/** Up Next's entries offer Remove from Queue, and Remove from Playlist when they came from it. */
const upNextFacts = (entry: QueueEntry): QueueItemFacts => ({
  queueKey: entry.key,
  playlistItem: playlistItemOf(entry),
});

/** History's entries are behind the playing one: nothing to remove from the queue. */
const historyFacts = (entry: QueueEntry): QueueItemFacts => ({
  playlistItem: playlistItemOf(entry),
});

/**
 * Checked queue entries as the bar acts on them: each entry's song, with [facts] about it. A
 * Library song needs its full row, read as it's checked; until the read settles there's no
 * target, and a song it didn't find is left out.
 */
function queueTarget(
  selected: readonly QueueEntry[],
  tracks: ReadonlyMap<string, QueueTrack>,
  libraryRows: LibraryRows,
  facts: (entry: QueueEntry) => QueueItemFacts,
): ActionItems | null {
  const items: TrackItem[] = [];
  for (const entry of selected) {
    const menu = songMenuTarget(entry.trackId, tracks.get(entry.trackId));
    if (menu === null) continue;
    if (menu.kind === "library") {
      const song = libraryRows.get(menu.id);
      if (song === undefined) return null;
      if (song === null) continue;
      items.push({ song, ...facts(entry) });
    } else if (menu.kind === "stream") items.push({ ytSong: menu.song, ...facts(entry) });
    else items.push({ unsearched: menu.song, ...facts(entry) });
  }
  return items.length === 0 ? null : tracksTarget(items);
}

/** The lifted copy only follows the finger. */
const ignore = (): void => undefined;

/** Up Next rows' stand-ins while a Magic Queue batch is picked, heard as one busy group. */
function UpNextSkeletons() {
  return <TrackSkeletons trailing="queue" />;
}

/**
 * The Queue list's rows: History under its heading, then Up Next under its sticky bar, or under
 * two while "Added by you" has songs: its own, and `bar` over the rest, when there is any.
 */
type QueueRow =
  | { readonly kind: "historyHead" }
  | { readonly kind: "history"; readonly entry: QueueEntry }
  | { readonly kind: "added"; readonly count: number }
  | { readonly kind: "bar"; readonly count: number; readonly second: boolean }
  | {
      readonly kind: "opening";
      readonly status: MagicOpeningStatus;
      readonly height: number;
      readonly visible: boolean;
    }
  /** A party's waiting requests, between History and Up Next (#48). */
  | { readonly kind: "requests" }
  | { readonly kind: "upNext"; readonly entry: QueueEntry; readonly index: number };

const HISTORY_HEAD: QueueRow = { kind: "historyHead" };
const REQUESTS_ROW: QueueRow = { kind: "requests" };
const NO_REQUESTS: readonly PartyRequestShown[] = [];

// Repeat is the header's alone. Only an actual change in play order, playing position, source or
// shuffle (what a drop does to "Added by you") affects the list and its actions.
const listQueue = (queue: QueueState) => queue;
const sameListQueue = (a: QueueState, b: QueueState) =>
  a.entries === b.entries &&
  a.index === b.index &&
  a.context === b.context &&
  a.shuffle === b.shuffle;

const missingBySongs = new WeakMap<ReturnType<typeof useMissingSongs>, ReadonlySet<string>>();
const idsOfMissing = (songs: ReturnType<typeof useMissingSongs>): ReadonlySet<string> => {
  const known = missingBySongs.get(songs);
  if (known !== undefined) return known;
  const ids = new Set<string>();
  for (const song of songs) ids.add(String(song.id));
  missingBySongs.set(songs, ids);
  return ids;
};

/** A row's key in the list. */
const queueKey = (row: QueueRow): string =>
  row.kind === "history"
    ? `history:${row.entry.key}`
    : row.kind === "upNext"
      ? row.entry.key
      : // Legend List works out where the second heading pushes this one out only as its key or
        // index changes, and a drag into the section moves that place with neither.
        row.kind === "added"
        ? `added:${row.count}`
        : row.kind;

/** What a row does that neither moves nor fades. */
const STAYS = { initialValues: {}, animations: {} };

const rowType = (row: QueueRow): QueueRow["kind"] => row.kind;

function enterQueuedSong(frame: EntryAnimationsValues) {
  "worklet";
  const visible =
    frame.targetGlobalOriginY !== undefined &&
    frame.targetHeight !== undefined &&
    frame.windowHeight !== undefined &&
    frame.targetGlobalOriginY < frame.windowHeight &&
    frame.targetGlobalOriginY + frame.targetHeight > 0;
  const duration = layoutDuration(200);
  if (!visible || duration === 0) return { initialValues: {}, animations: {} };
  return {
    initialValues: { opacity: 0 },
    animations: { opacity: withTiming(1, timingConfig(duration)) },
  };
}

// Queue keys are monotonic. A counter boundary tags even duplicate tracks without
// diffing a long queue. Retire it so scrolling a new cell into view cannot replay it.
function useNewQueueKeys(nextKey: number, playingKey: string | null, motion: boolean) {
  const [previous, setPrevious] = useState({ nextKey, playingKey, motion });
  const [first, setFirst] = useState<number | null>(null);
  if (
    previous.nextKey !== nextKey ||
    previous.playingKey !== playingKey ||
    previous.motion !== motion
  ) {
    setPrevious({ nextKey, playingKey, motion });
    setFirst(
      motion && previous.motion && previous.playingKey === playingKey && previous.nextKey < nextKey
        ? previous.nextKey
        : null,
    );
  }
  useEffect(() => {
    if (first === null) return;
    const timer = setTimeout(() => setFirst(null), motionDuration(MOTION_MS.artworkCrossfade));
    return () => clearTimeout(timer);
  }, [first]);
  return first;
}

/**
 * Whether what is [present] came while in sight ([motion]), for as long as its entrance lasts:
 * a cell that draws it again after a scroll must not play it again.
 */
function useJustCame(present: boolean, motion: boolean): boolean {
  const [was, setWas] = useState({ present, motion });
  const [came, setCame] = useState(false);
  if (was.present !== present || was.motion !== motion) {
    setWas({ present, motion });
    setCame(present && !was.present && motion && was.motion);
  }
  useEffect(() => {
    if (!came) return;
    const timer = setTimeout(() => setCame(false), motionDuration(MOTION_MS.artworkCrossfade));
    return () => clearTimeout(timer);
  }, [came]);
  return came;
}

const rowSize = (row: QueueRow, rowHeight: number, requestsHeight: number): number =>
  row.kind === "opening"
    ? row.height
    : row.kind === "historyHead"
      ? SECTION_HEAD
      : row.kind === "bar" || row.kind === "added"
        ? BAR
        : row.kind === "requests"
          ? requestsHeight
          : rowHeight;

/**
 * Adds Up Next's rows from place [from] to [to]: its [entries], with the second heading over the
 * one at [heading], when there's one. That heading takes a place, so those under it are one on.
 */
const pushUpNext = (
  rows: QueueRow[],
  entries: readonly QueueEntry[],
  heading: number | null,
  from: number,
  to: number,
): void => {
  for (let place = from; place < to; place++) {
    if (place === heading) {
      rows.push({ kind: "bar", count: entries.length - heading, second: true });
      continue;
    }
    const index = heading !== null && place > heading ? place - 1 : place;
    rows.push({ kind: "upNext", entry: entries[index]!, index });
  }
};

/** The sticky bar's offset in the list: below History and its heading, when there's any. */
const barOffset = (history: number, rowHeight: number): number =>
  history === 0 ? 0 : SECTION_HEAD + history * rowHeight;

type UpNextListProps = {
  active?: boolean;
  /** The Queue owns the screen, even if the list stays active through a turn. */
  visible?: boolean;
  bottomInset: number;
  ground: GroundColors;
  paneTop: number;
};

/**
 * The Queue's list. History (the entries behind the current one, which
 * Previous steps back through) sits above a sticky bar with the toggles and
 * the Up Next heading, then Up Next. The songs lined up by hand that come next
 * have a heading of their own, "Added by you", and the Up Next one follows
 * them, sticking in its turn. Each showing opens at the start of Up
 * Next, History out of sight above it (`upNextScroll`).
 *
 * History rows play again on a tap, which gives the entries after them back
 * to Up Next. Up Next: tap a row to play it, X to remove it, and drag its
 * handle to move it. Near either edge a drag scrolls the list. A long press
 * on any row opens its song menu, and the finger can slide on to an entry
 * and lift to pick it: the list doesn't scroll while it's held.
 *
 * Select on that menu puts the row's list in selection mode: Up Next or History, never both.
 * A tap then toggles a row of that list, and the other list's rows wait.
 *
 * A drag runs on the UI thread (`catalog/rowDrag.ts`): the lifted row follows the
 * finger and the others step aside with no React render per movement or drop
 * target. On drop the lifted copy settles into its slot, then the new order
 * lands in one render with the offsets reset, and stays shown
 * (`withPendingMoves`) until the queue has it.
 *
 * The list is Legend List's Reanimated one: its sticky bar follows the
 * scroll as Reanimated reads it. The plain list's follows a scroll event it
 * builds again whenever the bar's index changes, and a reshuffle that
 * emptied History (as one did before #797) moved the bar to the top as the
 * list scrolled there, so the bar missed that scroll and stayed drawn at
 * History's old height, over Up Next (#706).
 *
 * Scrolled into History, or more than a screen down Up Next, a pill over the
 * list's bottom brings back the start of Up Next (`FloatingPill`); the
 * list's end leaves room for it, so the last row can scroll clear of it.
 *
 * While a Magic Queue picks its next batch, skeleton rows stand where it will
 * land: in place of "Nothing up next.", or under the songs already in Up
 * Next, which stay put (docs/spec.md, Skeletons). Once its songs are in, a
 * footnote under the last one says more arrive as it learns (#1376).
 *
 * [ground] is the sheet's ground, and [paneTop] where the Queue view sits on
 * the sheet: the sticky bar draws its slice of the ground.
 */
export const UpNextList = memo(function UpNextList({
  active = true,
  visible = active,
  ground,
  ...pane
}: UpNextListProps) {
  const reduceMotion = useReducedMotion();
  const [hold] = useState(() => makeQueueHold<QueueRow>());
  // Before the new order: the shuffle's tap itself holds the list.
  useLayoutEffect(() => {
    if (!visible) return;
    let live = true;
    const stop = askedShuffle.subscribe(() => {
      const on = askedShuffle.get();
      // After the commit in which the button answers.
      void Promise.resolve().then(() => {
        if (live) hold.ask(on);
      });
    });
    return () => {
      live = false;
      stop();
      hold.drop();
    };
  }, [visible, hold]);
  const moves = visible && !reduceMotion;
  const shown = useQueueChanges(
    useStoreSelector(queueState, listQueue, sameListQueue),
    useUpNextReshuffles(),
  );
  const { rows, turning } = useCoveredOrder(shown, shown.orders, { moves, turn: hold.turn });
  return (
    <GroundColoursContext value={ground}>
      <UpNextRows
        {...pane}
        queue={rows.queue}
        reshuffles={rows.reshuffles}
        orders={rows.orders}
        hold={hold}
        turning={turning}
        active={active}
        visible={visible}
      />
    </GroundColoursContext>
  );
});

/** `UpNextList` with the queue it shows, whose rows change places out of sight (`useCoveredOrder`). */
const UpNextRows = memo(function UpNextRows({
  active,
  visible,
  bottomInset: paneInset,
  paneTop,
  queue,
  reshuffles,
  orders,
  hold,
  turning,
}: Required<Omit<UpNextListProps, "ground">> & {
  queue: QueueState;
  reshuffles: number;
  /** The changes so far that came under a picture. */
  orders: number;
  hold: QueueHold<QueueRow>;
  turning: SharedValue<boolean>;
}) {
  const { language, strings } = useLocalisation();
  useRenderCount("UpNextList");
  useRenderCost("UpNextList");

  const reduceMotion = useReducedMotion();
  const [pending, setPending] = useState<readonly PendingMove[]>([]);
  const shown = useMemo(() => withPendingMoves(queue, pending), [queue, pending]);
  const entries = useMemo(() => upNext(shown), [shown]);
  const adders = useQueueAdders(queue.context, entries);
  const added = useMemo(() => addedByYou(shown).length, [shown]);
  const history = useMemo(() => queueHistory(shown), [shown]);
  const tracks = useQueueTracks(queue.entries);
  const missingIds = idsOfMissing(useMissingSongs());
  const playingKey = currentEntry(queue)?.key ?? null;
  const pass = useSyncExternalStore(magicOpeningStatus.subscribe, magicOpeningStatus.get);
  const sessionId = queue.context?.kind === MAGIC_QUEUE_CONTEXT ? queue.context.id : null;
  const continuation = useStoreSelector(
    magicSession,
    useCallback(
      (session: ReturnType<typeof magicSession.get>) => {
        if (!session?.continuation || session.id !== sessionId) return null;
        return session.batches === 0 ? "starting" : "started";
      },
      [sessionId],
    ),
  );
  // The first batch can land just before playback clears its opening status.
  const showOpening = !continuation || (continuation === "starting" && entries.length === 0);
  const openingStatus = showOpening && sessionId === pass?.sessionId ? pass : null;
  const batchLoading =
    useMagicBatchLoading() && (continuation !== "starting" || entries.length === 0);
  const batchFailed = useMagicBatchFailed();
  const emptySeed = useMagicBatchEmptySeed();
  const footnote = useMagicQueueFootnote();
  const libraryOnly = useMagicQueueLibraryOnly();

  // A party's waiting requests sit between History and the bar; each showing opens on them.
  const party = useParty();
  const requests = party?.waiting ?? NO_REQUESTS;
  const { height: windowHeight, fontScale = 1 } = useWindowDimensions();
  const rowHeight = twoLineRowHeight(fontScale);
  const requestsHeight = partyRequestsHeight(requests.length, rowHeight);
  const barIndex = (history.length > 0 ? history.length + 1 : 0) + (requests.length > 0 ? 1 : 0);
  // With songs on both sides the second heading takes a place among Up Next's rows.
  const split = added > 0 && (added < entries.length || openingStatus !== null);
  const statusLines = fontScale > 1.2 ? 3 : 2;
  const statusHeight = openingStatus === null ? 0 : magicLineHeight(fontScale, statusLines);
  const upNextRows = entries.length + (split ? 1 : 0);
  // History sits above the start, out of sight, so only Up Next's rows are staged: a few a
  // frame until the screen and the draw distance under it are full, then the rest at once,
  // which the list leaves unmounted below.
  const mounts = useMemo(
    () =>
      listMounts({
        count: upNextRows,
        perFrame: UP_NEXT_PER_FRAME,
        screen: Math.ceil((windowHeight + DRAW_DISTANCE) / rowHeight),
      }).map((count) => barIndex + 1 + count),
    [upNextRows, windowHeight, rowHeight, barIndex],
  );
  const mounted = useStagedCount(active || mounts.length === 1 ? mounts : mounts.slice(0, -1));
  const whole = mounted >= barIndex + 1 + upNextRows;
  // The prepared list stages a viewport while the native surface is off screen.
  // Keep History and the opening rows stable while staging. Build the long
  // tail and its drag keys only once Legend List can actually show them.
  const openingCount = (mounts.at(-2) ?? mounts[0]!) - barIndex - 1;
  const opening = useMemo(() => {
    const rows: QueueRow[] = [];
    if (history.length > 0) rows.push(HISTORY_HEAD);
    for (const entry of history) rows.push({ kind: "history", entry });
    if (requests.length > 0) rows.push(REQUESTS_ROW);
    rows.push(
      added > 0
        ? { kind: "added", count: added }
        : { kind: "bar", count: entries.length, second: false },
    );
    pushUpNext(rows, entries, split ? added : null, 0, openingCount);
    return rows;
  }, [history, entries, added, split, openingCount, requests.length]);
  const rows = useMemo(() => {
    if (!whole || openingCount === upNextRows) return opening;
    const all = opening.slice();
    pushUpNext(all, entries, split ? added : null, openingCount, upNextRows);
    return all;
  }, [whole, opening, entries, added, split, openingCount, upNextRows]);
  const drawn = useMemo(() => (whole ? rows : rows.slice(0, mounted)), [whole, rows, mounted]);
  const secondIndex = barIndex + 1 + added;
  const secondDrawn = split && drawn.length > secondIndex;
  // A regular list item, so it can scroll away. Staging and drag keys count only real songs.
  const data = useMemo(() => {
    if (!openingStatus || (split && !secondDrawn)) return drawn;
    const withStatus = drawn.slice();
    withStatus.splice((split ? secondIndex : barIndex) + 1, 0, {
      kind: "opening",
      status: openingStatus,
      height: statusHeight,
      visible,
    });
    return withStatus;
  }, [drawn, openingStatus, split, secondDrawn, secondIndex, barIndex, statusHeight, visible]);
  const sticky = useMemo(
    () => (secondDrawn ? [barIndex, secondIndex] : [barIndex]),
    [barIndex, secondDrawn, secondIndex],
  );
  // Where each showing opens: the requests, when any wait, else the bar.
  const openAt = barOffset(history.length, rowHeight);
  const start = openAt + requestsHeight;
  const second = split ? start + BAR + added * rowHeight : null;
  // Up Next's start can reach the top however short it is: History stays out of sight.
  // The height renders the footer's room (the drag reads it on the UI thread,
  // `height`). Until the list is laid out it's the window's, which the list never
  // passes: with too little room Android stops the opening scroll short, up in History.
  const [listHeight, setListHeight] = useState(windowHeight);
  // Selecting (Select on a row's menu): Up Next and History each select on their own, and
  // starting one ends the other. The checked songs as the bar acts on them (`queueTarget`).
  // Library songs need their full rows, read as they're checked and dropped when selecting ends.
  const [libraryRows, setLibraryRows] = useState(NO_LIBRARY_ROWS);
  const upNextTarget = useCallback(
    (selected: readonly QueueEntry[]) => queueTarget(selected, tracks, libraryRows, upNextFacts),
    [tracks, libraryRows],
  );
  const historyTarget = useCallback(
    (selected: readonly QueueEntry[]) => queueTarget(selected, tracks, libraryRows, historyFacts),
    [tracks, libraryRows],
  );
  const listSelection = useListSelection({
    items: entries,
    keyOf: entryKey,
    target: upNextTarget,
    place: "nowPlaying",
  });
  const historySelection = useListSelection({
    items: history,
    keyOf: entryKey,
    target: historyTarget,
    place: "nowPlaying",
  });
  const upNextChecked = listSelection.selection;
  const historyChecked = historySelection.selection;
  const selection = upNextChecked ?? historyChecked;
  const selecting = selection !== null;
  const { end: endUpNext } = listSelection;
  const { end: endHistory } = historySelection;
  useLayoutEffect(() => {
    if (visible || !selecting) return;
    endUpNext();
    endHistory();
  }, [visible, selecting, endUpNext, endHistory]);
  useEffect(() => {
    if (selection === null) return;
    const ids = queueState
      .get()
      .entries.filter((entry) => selection.keys.has(entry.key))
      .flatMap((entry) => {
        const ref = parseTrackId(entry.trackId);
        return ref?.kind === "library" ? [ref.id] : [];
      });
    if (ids.length === 0) return;
    let live = true;
    // Each id read settles: its row, or null when the song is gone or the read failed.
    const settle = (songs: readonly LibrarySong[]) => {
      if (!live) return;
      setLibraryRows((before) => {
        const next = new Map(before);
        for (const id of ids) if (!next.has(id)) next.set(id, null);
        for (const row of songs) next.set(row.id, row);
        return next;
      });
    };
    songsWithIds(ids).then(settle, () => settle([]));
    return () => {
      live = false;
    };
  }, [selection]);
  if (selection === null && libraryRows !== NO_LIBRARY_ROWS) setLibraryRows(NO_LIBRARY_ROWS);

  // Under the last row, room for the Back to Current Song pill too, and while selecting for the
  // selection bar over the sheet's foot (`NowPlayingSelectionChrome`).
  const bottomInset = selecting ? paneInset + chrome.selectionBar + chrome.gap : paneInset;
  const endInset = bottomInset + FLOATING_PILL_ROOM;
  const endSpace = upNextEndSpace(listHeight, {
    bar: BAR + requestsHeight + (secondDrawn ? BAR : 0) + (data === drawn ? 0 : statusHeight),
    row: rowHeight,
    // While rows are still mounting, the room is for the ones drawn, so the start stays in reach.
    count: drawn.length - barIndex - 1 - (secondDrawn ? 1 : 0),
    bottomInset: endInset,
  });

  const onMove = useCallback((move: PendingMove, moved: Promise<void>) => {
    setPending((list) => [...list, move]);
    void moved.finally(() => setPending((list) => list.filter((other) => other !== move)));
  }, []);
  const dragCount = whole ? entries.length : openingCount - (split && openingCount > added ? 1 : 0);
  const keys = useMemo(
    () => Array.from({ length: dragCount }, (_, index) => entries[index]!.key),
    [entries, dragCount],
  );
  const listRef = useLegendListRef();
  const { drag, rowDrag, headingSeat, liftedStyle, height, scroll, stickyScroll, scrollRef } =
    useRowDrag({
      list: listRef,
      keys,
      rowHeight,
      bottomInset: endInset,
      // Up Next opens at its start under the bar, which History scrolls no lower than.
      lead: start + BAR + (split ? 0 : statusHeight),
      bar: BAR,
      keepLifted: true,
      scrollFloor: openAt,
      initialScroll: openAt,
      counter: "upNext",
      headingAt: split ? added : 0,
      headingHeight: BAR + (split ? statusHeight : 0),
      // Shuffled, a drop only changes the order, and right under the heading changes none.
      landsUnder: !shown.shuffle,
      onDrop: (key, _from, to, below) => {
        // Named by its neighbours, so a track change before the queue takes it keeps the order.
        const move = upNextMove(shown, key, to, below);
        onMove(move, moveQueueEntry(move));
      },
    });

  /** Whether what comes next is to show as it comes, as of the last commit. */
  const changesPlainly = useRef((): boolean => false);
  /** Tells the row at a height of the list as it stands, as of the last commit. */
  const rowsNow = useRef((): ((y: number) => QueueRow | null) => () => null);
  const listView = useRef<ComponentRef<typeof View>>(null);
  useLayoutEffect(
    () =>
      hold.holds(
        () =>
          scheduleOnUI(() => {
            // A scroll to where it stands ends a fling.
            scrollTo(scrollRef, 0, scroll.get(), false);
          }),
        listPicture(() => listView.current),
        () => changesPlainly.current(),
        () => rowsNow.current(),
      ),
    [hold, scrollRef, scroll],
  );

  const listValues = useMemo(() => ({ scrollOffset: stickyScroll }), [stickyScroll]);

  // Rows act through keyed handlers that read the entries on screen when they run.
  const onScreen = useRef({ entries, history, shown, listSelection, historySelection });
  useLayoutEffect(() => {
    onScreen.current = { entries, history, shown, listSelection, historySelection };
  });
  /** The row the first finger down came on, null for none it could read; null with no finger down. */
  const touched = useRef<{ readonly key: string | null } | null>(null);
  const { actions, pressRow, openMenu } = useMemo(() => {
    const trackOf = (key: string) =>
      queueState.get().entries.find((entry) => entry.key === key)?.trackId ??
      onScreen.current.shown.entries.find((entry) => entry.key === key)?.trackId;
    // The row's entry and the list it's in: Up Next's or History's.
    const listOf = (key: string) => {
      const current = onScreen.current;
      const upcoming = current.entries.find((entry) => entry.key === key);
      if (upcoming !== undefined) return { entry: upcoming, list: current.listSelection };
      const played = current.history.find((entry) => entry.key === key);
      return played === undefined ? null : { entry: played, list: current.historySelection };
    };
    const openMenu = (key: string) => {
      const trackId = trackOf(key);
      const row = listOf(key);
      if (trackId === undefined) return;
      // A row from the playlist playing offers Remove from Playlist, for its own entry.
      const playlistItem = queuePlaylistPlace(queueState.get(), key) ?? undefined;
      openQueuedSongActions(
        trackId,
        row === null
          ? { playlistItem }
          : { onSelect: () => row.list.start(row.entry), playlistItem },
      );
    };
    const anySelecting = () =>
      onScreen.current.listSelection.selecting || onScreen.current.historySelection.selecting;
    const pressRow = (key: string) => {
      if (!anySelecting()) {
        countInteraction("songTap");
        void playQueueEntry(key);
        return;
      }
      // Selecting, a tap toggles a row of the list selecting; the other list's rows wait.
      const row = listOf(key);
      if (row?.list.selecting === true) row.list.toggle(row.entry);
    };
    // A press is for the row the finger came down on: its view may show another song by now. With
    // no finger down it is a screen reader's, which names its row.
    const pressed = (key: string) => (touched.current === null ? key : touched.current.key);
    const actions: QueueRowActions = {
      onTouched: (key) => {
        // Over a picture the eye reads another row there: the finger is on none.
        touched.current ??= { key: hold.covers() ? null : key };
      },
      onPress: (key) => {
        const on = pressed(key);
        if (on !== null) pressRow(on);
      },
      onLongPress: (key) => {
        const on = pressed(key);
        if (on !== key) holdNoSong();
        if (on !== null) openMenu(on);
      },
      onRemove: (key) => {
        const on = pressed(key);
        if (on !== null && !anySelecting()) void removeQueueEntries([on]);
      },
      onAction: (key, name) => {
        const index = onScreen.current.entries.findIndex((entry) => entry.key === key);
        if (name === "longpress") openMenu(key);
        else if (anySelecting()) return;
        else if (name === "remove") void removeQueueEntries([key]);
        else if (name === "moveUp")
          void moveQueueEntry(upNextMove(queueState.get(), key, index - 1));
        else if (name === "moveDown")
          void moveQueueEntry(upNextMove(queueState.get(), key, index + 1));
      },
    };
    return { actions, pressRow, openMenu };
  }, [hold]);
  const onNoFinger = useCallback(() => {
    touched.current = null;
  }, []);
  // A tap while the list is held acts on the row the eye read as the finger went down (#3358).
  const heldRow = useRef<{ key: string; part: ReturnType<typeof queueRowPart> } | null>(null);
  const onHeldTouch = useCallback(
    ({ x, y, width }: HeldTouch) => {
      const row = hold.rowAt(y);
      const { listSelection: upcoming, historySelection: played } = onScreen.current;
      const plain = row?.kind === "history" || upcoming.selecting || played.selecting;
      heldRow.current =
        row?.kind === "history" || row?.kind === "upNext"
          ? { key: row.entry.key, part: plain ? "row" : queueRowPart(x, width) }
          : null;
    },
    [hold],
  );
  const onHeldPress = useCallback(() => {
    const row = heldRow.current;
    if (row?.part === "remove") void removeQueueEntries([row.key]);
    else if (row?.part === "row") pressRow(row.key);
  }, [pressRow]);
  const onHeldLongPress = useCallback(() => {
    if (heldRow.current?.part === "row") openMenu(heldRow.current.key);
  }, [openMenu]);
  const [model] = useState(createSongListModel);

  // The sticky bar's slice of the sheet's ground, placed where the bar sits.
  const [listTop, setListTop] = useState(0);
  const motion = visible && !reduceMotion && drag === null && pending.length === 0;
  useLayoutEffect(() => {
    changesPlainly.current = () => {
      // Covered, the list would let go of the row under the finger.
      if (drag !== null || pending.length > 0) return true;
      const now = queueState.get();
      // The next song plays with neither its row nor the heading in sight: no row in sight moves.
      const goesOn =
        queue.index > 0 &&
        added !== 1 &&
        now.index === queue.index + 1 &&
        currentEntry(now)?.key === entries[0]?.key;
      const top = listRef.current?.getState().scroll ?? openAt;
      return goesOn && (top + listHeight <= start || top >= start + rowHeight);
    };
    rowsNow.current = () => {
      const place = { scroll: scroll.get(), bar: barIndex, barHeight: BAR };
      return (y) => queueRowAt(data, (row) => rowSize(row, rowHeight, requestsHeight), place, y);
    };
  });
  const newKeys = useNewQueueKeys(queue.nextKey, playingKey, motion);
  const requestsArriving = useJustCame(requests.length > 0, motion);
  const drawLanding = (key: string) => {
    const entry = entries.find((each) => each.key === key);
    if (entry === undefined) return null;
    const adder = adders.byKey.get(key);
    const source = queueSource(entry, tracks.get(entry.trackId), missingIds, false, adder);
    const row = model.row(source, { language }, key);
    return (
      <SongRow
        {...row}
        onPress={ignore}
        accessory={LIFTED_END}
        addedByInitial={adder?.initial}
        addedByPhotoUrl={adder?.photoUrl}
        addedByMore={adder?.more}
        reservesAddedBy={adders.reserved}
      />
    );
  };
  const places = () => ({
    top: paneTop + listTop,
    bottom: paneTop + listTop + listHeight - bottomInset,
    scroll: scroll.get(),
    start,
    bar: BAR,
    rowHeight,
    added: split ? added : null,
    status: statusHeight,
  });
  const { landing, end: endLandings } = useRequestLanding({
    party,
    entries,
    active: motion,
    places,
    drawRow: drawLanding,
  });
  const travel = useSharedValue(0);
  const groundTop = useSharedValue(0);
  const firstHead = useSharedValue(start);
  const secondHead = useSharedValue(second);
  const openStart = useSharedValue(openAt);
  useLayoutEffect(() => {
    groundTop.set(paneTop + listTop);
    firstHead.set(start);
    secondHead.set(second);
    openStart.set(openAt);
  }, [groundTop, firstHead, secondHead, openStart, paneTop, listTop, start, second, openAt]);
  // Sticky positions come from scroll transforms, so itemLayoutAnimation can't
  // carry a heading when the last request or the Added by you group leaves.
  const anchoredShift = useSharedValue(0);
  const previousBars = useRef({ start, second, openAt, visible, statusHeight, playingKey, orders });
  useLayoutEffect(() => {
    const before = previousBars.current;
    previousBars.current = { start, second, openAt, visible, statusHeight, playingKey, orders };
    anchoredShift.set(0);
    const passed = playingKey !== before.playingKey;
    if (!visible || !before.visible || openAt !== before.openAt || passed) {
      travel.set(0);
      return;
    }
    const slides = motion && orders === before.orders;
    const from = before.second !== null && added === 0 ? before.second : before.start;
    const removed = before.statusHeight - statusHeight;
    if (from === start && removed === 0) return;
    const end = removed !== 0 ? (before.second ?? before.start) + before.statusHeight : from;
    scheduleOnUI(() => {
      const top = scroll.get();
      const gap = from - start + removed;
      // When the entire gap is behind the sticky bar, compensate the scroll
      // instead of moving the song under the finger. Keep drag and sticky
      // offsets in step until Android delivers the scroll event.
      if (top >= end && gap > 0) {
        const next = top - gap;
        anchoredShift.set(gap);
        scrollTo(scrollRef, 0, next, false);
        scroll.set(next);
        stickyScroll.set(next);
        travel.set(0);
        return;
      }
      const distance = Math.max(top, from) - Math.max(top, start);
      if (!slides || distance === 0 || Math.abs(distance) >= windowHeight) return;
      travel.set(travel.get() + distance);
      travel.set(
        withTiming(0, {
          ...timingConfig(layoutDuration(MOTION_MS.skipIn)),
          easing: easeOutExpo,
        }),
      );
    });
  }, [
    motion,
    visible,
    start,
    second,
    openAt,
    added,
    scroll,
    travel,
    statusHeight,
    playingKey,
    orders,
    anchoredShift,
    scrollRef,
    stickyScroll,
    windowHeight,
  ]);

  const heads = useMemo<Heads>(
    () => ({ scroll, first: firstHead, second: secondHead, aside: headingSeat.ui, travel }),
    [scroll, firstHead, secondHead, headingSeat, travel],
  );
  const barGround = useMemo<Ground>(() => ({ top: groundTop, heads }), [groundTop, heads]);

  // The Queue stays mounted between showings (NowPlayingSheet's `QueuePane`),
  // hidden in an `Activity` that tears these effects down and sets them up
  // again on each showing. Each showing places the list at the start of Up
  // Next through Legend List, which draws the rows for that offset even if its
  // queue changed out of sight; while it shows, the place follows History
  // growing or emptying under it. A shuffle toggle, or a kind chosen on the
  // shuffle card (the one already chosen too), reorders Up Next with History
  // as it was: the list goes back to Up Next's start, from wherever it was
  // scrolled. It counts the reorders as they land, not the shuffle setting,
  // so a kind synced in from another device doesn't move the list.
  const [placement] = useState(() => upNextScroll<QueueState["context"]>());
  useLayoutEffect(() => {
    if (!active) placement.hide();
    placement.place(listRef.current, queue.context, openAt, reshuffles);
  }, [listRef, active, placement, queue.context, openAt, reshuffles]);
  useLayoutEffect(() => placement.hide, [placement]);

  // The Back to Current Song pill follows the scroll on the UI thread, and a
  // tap scrolls to where each showing opens. Hidden, the Queue drops it: the
  // next showing opens at the start of Up Next. Until the list reports a
  // scroll after a showing, the scroll is where it was when it hid, so the
  // pill waits for the showing's placement (`shownFrom`) rather than blink.
  const [pill, setPill] = useState<"up" | "down" | null>(null);
  const shownFrom = useSharedValue<number | null>(null);
  useLayoutEffect(() => {
    scheduleOnUI(() => {
      shownFrom.set(scroll.get());
    });
    return () => setPill(null);
  }, [shownFrom, scroll]);
  useAnimatedReaction(
    () => scroll.get(),
    (now) => {
      if (shownFrom.get() !== null && now !== shownFrom.get()) shownFrom.set(null);
    },
  );
  useAnimatedReaction(
    () => backToCurrentSong(scroll.get(), openStart.get(), height.get(), shownFrom.get()),
    (now, before) => {
      if (now !== before) scheduleOnRN(setPill, now);
    },
  );
  const backToStart = useCallback(() => {
    void listRef.current?.scrollToOffset({ offset: openAt, animated: !reduceMotion });
  }, [listRef, openAt, reduceMotion]);

  const { offset: headingOffset } = headingSeat.ui;
  const openingShift = useAnimatedStyle(() => ({
    transform: [{ translateY: headingOffset.get() }],
  }));
  // Keep a position component on the list even while hidden or dragging.
  // Removing it remounts all cells, including the gesture under the finger.
  const moveRow = useCallback<LayoutAnimationFunction>(
    (frame) => {
      "worklet";
      // Under a picture the rows change out of sight (`useCoveredOrder`): none moves.
      return motion &&
        !turning.get() &&
        frame.currentOriginY - frame.targetOriginY !== anchoredShift.get()
        ? rowTransition(frame)
        : STAYS;
    },
    [motion, anchoredShift, turning],
  );
  const [batchAt, setBatchAt] = useState<number | null>(null);
  // Remember where the placeholders began even if append and completion
  // arrive together. Retire the marker after the replacement rows mount.
  if (batchLoading && visible && (batchAt === null || batchAt > entries.length))
    setBatchAt(entries.length);
  if (!visible && batchAt !== null) setBatchAt(null);
  useEffect(() => {
    if (batchLoading || batchAt === null) return;
    const timer = setTimeout(() => setBatchAt(null), motionDuration(MOTION_MS.skipIn));
    return () => clearTimeout(timer);
  }, [batchLoading, batchAt]);
  const revealPicks = openingStatus?.phase === "refining" && motion;
  // Only the opening line, the requests and a batch's new songs move by it: without any of them a
  // turn of the pages draws no row again (#3451).
  const rowMotion = motion && (openingStatus !== null || requests.length > 0 || batchAt !== null);
  const renderItem = useCallback(
    ({ item }: { item: QueueRow }) => {
      if (item.kind === "historyHead") return <SectionHead label={strings.playbackText.history} />;
      if (item.kind === "added") return <UpNextBar place="first" added count={item.count} />;
      if (item.kind === "bar")
        return (
          <UpNextBar place={item.second ? "second" : "first"} added={false} count={item.count} />
        );
      if (item.kind === "opening")
        return (
          <SeatedRow
            seat={headingSeat}
            style={openingShift}
            exiting={rowMotion ? leaveContent : undefined}
          >
            <MagicOpeningLine
              key={`${item.status.sessionId}:${language}`}
              status={item.status}
              height={item.height}
              visible={item.visible}
              lines={statusLines}
            />
          </SeatedRow>
        );
      if (item.kind === "requests")
        return (
          <Animated.View exiting={rowMotion ? leaveContent : undefined}>
            <Suspense fallback={null}>
              <PartyRequestsSection
                waiting={requests}
                height={rowHeight}
                arriving={requestsArriving}
                moving={rowMotion}
              />
            </Suspense>
          </Animated.View>
        );
      const track = tracks.get(item.entry.trackId);
      const played = item.kind === "history";
      // Only the rows of the list selecting show checks.
      const checked = played ? historyChecked : upNextChecked;
      // Only Up Next says who added a song: History has no adder cell.
      const adder = played ? undefined : adders.byKey.get(item.entry.key);
      const row = model.row(
        queueSource(item.entry, track, missingIds, played, adder),
        checked === null
          ? { language }
          : {
              language,
              selection: checked.keys.has(item.entry.key) ? "checked" : "unchecked",
            },
        item.entry.key,
      );
      if (played) return <HistoryRow shown={row} actions={actions} selecting={selecting} />;
      const justAdded =
        newKeys !== null && item.entry.contextIndex === null && Number(item.entry.key) >= newKeys;
      const arrival = justAdded
        ? enterQueuedSong
        : rowMotion &&
            (revealPicks || (batchAt !== null && item.index >= batchAt)) &&
            item.entry.contextIndex !== null
          ? enterContent
          : undefined;
      // Keep the wrapper mounted through phase and visibility changes, including mid-gesture.
      return (
        <OrderRow
          inSight={undefined}
          song={item.entry.key}
          turned={false}
          comes={arrival !== undefined}
          entering={arrival}
          exiting={undefined}
        >
          <UpNextRow
            shown={row}
            index={item.index}
            title={track?.title ?? strings.playbackText.song}
            up={item.index > 0}
            // Only the last row's changes as Up Next grows or shrinks.
            down={item.index < entries.length - 1}
            lifted={drag?.key === item.entry.key || landing.has(item.entry.key)}
            drag={rowDrag}
            actions={actions}
            selecting={selecting}
            adder={adder}
            reservesAdder={adders.reserved}
          />
        </OrderRow>
      );
    },
    [
      tracks,
      missingIds,
      drag,
      landing,
      rowDrag,
      entries.length,
      model,
      actions,
      strings,
      language,
      upNextChecked,
      historyChecked,
      selecting,
      adders,
      requests,
      requestsArriving,
      openingShift,
      headingSeat,
      revealPicks,
      newKeys,
      batchAt,
      rowMotion,
      statusLines,
      rowHeight,
    ],
  );
  // Legend List re-renders a row only when its item or extraData changes, and a
  // queue picked back up after JS restarted learns its tracks after the first render;
  // the adders are read after it too (#2120), and a Jam's cells learn the owner's account after it.
  const fixedSize = useCallback(
    (row: QueueRow) => rowSize(row, rowHeight, requestsHeight),
    [rowHeight, requestsHeight],
  );
  const rowState = useMemo(
    () => ({
      tracks,
      missingIds,
      drag,
      landing,
      selection,
      adders,
      requests,
      requestsArriving,
      rowHeight,
      rowMotion,
      newKeys,
    }),
    [
      tracks,
      missingIds,
      drag,
      landing,
      selection,
      adders,
      requests,
      requestsArriving,
      rowHeight,
      rowMotion,
      newKeys,
    ],
  );

  const failure = batchFailed ? (
    <RecommendationsFailed onRetry={retryMagicBatch} style={{ paddingTop: CELL * 2 }} />
  ) : emptySeed !== null ? (
    <RecommendationsFailed
      message={strings.playbackText.noSongsFoundLikeValue(emptySeed)}
      onRetry={retryMagicBatch}
      style={{ paddingTop: CELL * 2 }}
    />
  ) : null;

  const footnoteLine =
    footnote || libraryOnly ? (
      <View style={{ paddingTop: CELL * 2, gap: CELL }}>
        {libraryOnly ? (
          <Text variant="footnote" tone="secondary">
            {strings.playbackText.yTMusicIsOffSoOnlyYourLibraryPlays}
          </Text>
        ) : null}
        {footnote ? (
          <Text variant="footnote" tone="secondary">
            {strings.playbackText.moreSongsArriveAsTheMagicQueueLearns}
          </Text>
        ) : null}
      </View>
    ) : null;

  const footer =
    openingStatus?.phase === "search" ? (
      <TrackSkeletons count={5} trailing="queue" />
    ) : openingStatus ? null : batchLoading ? (
      <UpNextSkeletons />
    ) : entries.length > 0 ? (
      (failure ?? footnoteLine)
    ) : (
      <View style={{ paddingTop: CELL * 2 }}>
        {failure ?? (
          <Text variant="subheadline" tone="secondary">
            {playingKey === null
              ? strings.playbackText.nothingIsPlaying
              : strings.playbackText.nothingUpNext}
          </Text>
        )}
      </View>
    );

  const liftedEntry = drag === null ? undefined : entries.find((entry) => entry.key === drag.key);
  const lifted =
    liftedEntry === undefined
      ? null
      : model.row(
          queueSource(
            liftedEntry,
            tracks.get(liftedEntry.trackId),
            missingIds,
            false,
            adders.byKey.get(liftedEntry.key),
          ),
          { language },
          liftedEntry.key,
        );
  const liftedAdder = liftedEntry === undefined ? undefined : adders.byKey.get(liftedEntry.key);

  return (
    <View
      ref={listView}
      collapsable={false}
      className="flex-1 overflow-hidden"
      onLayout={(event) => {
        const { y, height: measured } = event.nativeEvent.layout;
        setListTop(y);
        // Hidden behind another view, the list may be laid out empty: keep its last height.
        if (measured > 0) {
          height.set(measured);
          setListHeight(measured);
        }
      }}
    >
      {active && <QueueVisible />}
      <HeldQueueList
        held={hold.held}
        onTouch={onHeldTouch}
        onPress={onHeldPress}
        onLongPress={onHeldLongPress}
        onNoFinger={onNoFinger}
      >
        <BarGroundContext value={barGround}>
          <AnimatedLegendList
            ref={listRef}
            // It stops scrolling while a long-pressed finger is held, so the finger can slide from
            // a row to its menu's entries (#1626). Its own `scrollEnabled` still stops it for a drag.
            renderScrollComponent={queueListScroll}
            refScrollView={scrollRef}
            className="flex-1"
            data={data}
            itemLayoutAnimation={moveRow}
            keyExtractor={queueKey}
            getItemType={rowType}
            getFixedItemSize={fixedSize}
            renderItem={renderItem}
            extraData={rowState}
            estimatedItemSize={rowHeight}
            initialScrollOffset={openAt}
            stickyHeaderIndices={sticky}
            sharedValues={listValues}
            recycleItems
            // No anchor: Android's anchor held a long Up Next's end in place as the Queue first
            // showed, so the list jumped to its last rows and drew every row twice (#1488).
            // Placement keeps the start of Up Next in sight instead (`upNextScroll`).
            maintainVisibleContentPosition={false}
            alwaysRender={drag === null ? undefined : { keys: [drag.key] }}
            scrollEnabled={drag === null}
            onScrollBeginDrag={endLandings}
            scrollEventThrottle={16}
            // At least as tall as it takes to open at the start of Up Next. As rows are staged the
            // footer's room can shrink before they take its place, and Android would pull the
            // scroll back into History (#2755).
            contentContainerStyle={{ minHeight: openAt + listHeight, paddingBottom: endInset }}
            ListFooterComponent={
              <View style={{ minHeight: endSpace }}>
                <MotionSlot
                  active={motion}
                  swapKey={
                    openingStatus?.phase ??
                    (batchLoading
                      ? "batch"
                      : failure
                        ? "failure"
                        : entries.length
                          ? "note"
                          : "empty")
                  }
                >
                  {whole ? footer : null}
                </MotionSlot>
              </View>
            }
          />
        </BarGroundContext>
      </HeldQueueList>
      {pill !== null && drag === null && (
        <FloatingPillLook
          icon={pill === "up" ? IconArrowUp : IconArrowDown}
          label={strings.playbackText.currentSong}
          accessibilityLabel={strings.playbackText.backToCurrentSong}
          bottom={bottomInset}
          onPress={backToStart}
        />
      )}
      {drag !== null && (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute left-0 right-0 top-0 bg-surface"
          style={[{ height: rowHeight }, liftedStyle]}
        >
          {lifted !== null && (
            <SongRow
              {...lifted}
              onPress={ignore}
              accessory={LIFTED_END}
              addedByInitial={liftedAdder?.initial}
              addedByPhotoUrl={liftedAdder?.photoUrl}
              addedByMore={liftedAdder?.more}
              reservesAddedBy={adders.reserved}
            />
          )}
        </Animated.View>
      )}
    </View>
  );
});

function QueueVisible() {
  usePerfVisible("queue");
  return null;
}
