import { motionDuration, useReducedMotion } from "@/motion/motionDuration";
import type { PlaylistDates } from "./usePlaylistDates";
import { entryReleaseSong, releaseSongDate } from "./releaseSong";
import {
  PlaylistRecommendations,
  usePlaylistRecommendationsSelection,
  suggestionsSectionHeight,
  usePlaylistSuggestionsVisit,
} from "./PlaylistRecommendations";
import { drawsNativeRows } from "./drawsNativeRows";
import { useGoToSuggestionsPill } from "./useGoToSuggestionsPill";
import IconGripVertical from "@tabler/icons-react-native/IconGripVertical";
import IconPlus from "@tabler/icons-react-native/IconPlus";
import type { LegendListRef } from "@legendapp/list/react-native";
import {
  ICON,
  MOTION_MS,
  entryAdder,
  goToSuggestionsScroll,
  moveItem,
  playingSongAway,
  playingSongMarks,
  playingSongScroll,
  playlistAddSongsPath,
  playlistPillShown,
  playlistQueueItems,
  playlistQueueStart,
  selectableRows,
  playlistSuggestionsPlace,
  type PlaylistPill as PlaylistPillShown,
  type PlaylistPlace,
  type CollaborationMember,
  type IndexEntry,
  type PlaylistAbilities,
  type PlaylistItem,
  type QueueContext,
  type RowMenuAction,
  type YtQuietReason,
} from "@wave/core";
import {
  cloneElement,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { useWindowDimensions, View, type AccessibilityActionInfo } from "react-native";

import { Text } from "@/components/Text";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, {
  type EntryExitAnimationFunction,
  type ExitAnimationsValues,
  type LayoutAnimationFunction,
  type SharedValue,
  useAnimatedReaction,
  useDerivedValue,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import {
  CompactTitleHead,
  useCompactTitleList,
  type ScrollableList,
} from "@/components/CompactTitle";
import { router } from "@/lib/timingRouter";
import { FLOATING_PILL_ROOM } from "@/components/FloatingPill";
import { afterPaint } from "@/lib/afterPaint";
import { makeExternalStore } from "@wave/client/externalStore";
import { useRenderCost } from "@/lib/renderCost";
import { useFlightRows } from "@/catalog/albumOpening";
import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";
import { leastPlaylistHead } from "@/catalog/playlistHeadHeight";
import { QuietFooter } from "@/catalog/QuietFooter";
import { QuietState } from "@/catalog/QuietState";
import { TrackSkeletons } from "@/catalog/Skeletons";
import { useLocalisation } from "@/localisation/localisation";
import { useDraggedRow, useRowDrag, type DragRows } from "@/catalog/rowDrag";
import { useChromeInset } from "@/chrome/chrome";
import { useOverlayHeaderHeight } from "@/components/ScreenHeader";
import { currentPath } from "@/library/routes";
import { playPlaylist } from "@/playback/actions";
import { openTrackActions, openUnsearchedActions, type MenuOptions } from "@/playback/ActionsMenu";
import type { ActionItems, TrackItem } from "@/playback/actionTargets";
import { runTrackSwipe } from "@/playback/rowSwipe";
import { dragRowsThrough } from "@/selection/dragRows";
import { useDragSelect } from "@/selection/useDragSelect";
import { useListSelection } from "@/selection/useListSelection";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { SongList, type SongListSelection } from "@/songs/SongList";
import { librarySongEntry, type SongListEntry } from "@/songs/songListSources";
import type { SongRowActions } from "@/songs/SongRow";
import { useThemeColor } from "@/theme/useThemeColor";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { showToast } from "@/overlay/toast";
import { openYtSongActions, runYtSongSwipe } from "@/ytmusic/YtSongActions";

import { explainUnavailable, openUnavailableEntryActions } from "./UnavailableEntry";
import type { PlaylistEntryRow, SongRow } from "@wave/client";
import { useDragSelectPreview } from "./dragSelectPreview.ts";
import {
  entryText,
  FIND_FIELD_HEIGHT,
  FindFrame,
  FindHead,
  useFindInLegendList,
} from "./FindInPlaylist";
import { PlaylistPill } from "./PlaylistPill";
import { movePlaylistItem, removePlaylistItems } from "./playlists";
import { useSpineEntries } from "./useSpine";
import { MotionMark, usePresence } from "@/motion/MotionPresence";
import { useFlightLanded } from "@/motion/FlightLayer";
import { useLateContent } from "@/motion/lateContent";
import { usePageFlight } from "@/motion/pageFlight";
import { useRowArrivals } from "@/motion/rowArrivals";
import { rowTransition } from "@/motion/rowTransition";
import { SeatedRow } from "@/motion/SeatedRow";
import { useScreenSight } from "@/lib/screenSight";
import { MotionSlot, leaveContent } from "@/motion/MotionSlot";
import { Press } from "@/motion/Press";

/** What the list holds besides the entries: the empty note, then the recommendations. */
type Slot = { readonly kind: "empty" } | { readonly kind: "recommendations" };
type Item = PlaylistPageEntry | Slot;

/**
 * A song of a playlist's page, in its place. A playlist Wave keeps names the place ([itemId]),
 * which its edits go by; any other gives each place a [key] that stays its own as songs arrive.
 */
export type PlaylistPageEntry = PlaylistItem<NativeYtSong, SongRow> &
  (
    | Pick<PlaylistEntryRow, "itemId" | "addedBy">
    | { readonly key: string; readonly itemId?: undefined; readonly addedBy?: undefined }
  );

/**
 * [entries] as those of a playlist Wave keeps, or undefined when it's another's. One reader fills
 * a page, so its first entry tells for all of them.
 */
const keptRows = (
  entries: readonly PlaylistPageEntry[],
): readonly PlaylistEntryRow[] | undefined => {
  const areKept = (listed: readonly PlaylistPageEntry[]): listed is readonly PlaylistEntryRow[] =>
    listed[0]?.itemId !== undefined;
  return entries.length === 0 ? NO_ITEMS : areKept(entries) ? entries : undefined;
};

const EMPTY: Slot = { kind: "empty" };
const RECOMMENDATIONS: Slot = { kind: "recommendations" };

const entryOf = (item: Item): PlaylistPageEntry | null => ("kind" in item ? null : item);

/** Each entry is its own row and selection item, so a song in the playlist twice is checked per copy. */
const entryKey = (item: PlaylistPageEntry): string => {
  const { itemId } = item;
  return itemId === undefined ? item.key : String(itemId);
};
const itemKey = (item: Item): string => ("kind" in item ? item.kind : entryKey(item));
// A playlist in insertion order already has a searchable index in its drag keys.
// Verify the whole order once. A move or a sort can put any occurrence out of order.
const occurrenceLookup = (order: readonly PlaylistPageEntry[], keys: readonly string[]) => {
  let previous = -Infinity;
  for (const key of keys) {
    const id = Number(key);
    if (!(id > previous)) {
      const positions = new Map<string, number>();
      keys.forEach((key, index) => positions.set(key, index));
      return (key: string) => {
        const index = positions.get(key);
        return index === undefined ? undefined : order[index];
      };
    }
    previous = id;
  }
  return (key: string) => {
    const id = Number(key);
    let low = 0;
    let high = keys.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const candidate = keys[mid]!;
      if (candidate === key) return order[mid];
      if (Number(candidate) < id) low = mid + 1;
      else high = mid;
    }
    return undefined;
  };
};

const slotType = (item: Item): string => ("kind" in item ? item.kind : "entry");
/** The empty note and the recommendations size themselves. */
const slotSize = (): undefined => undefined;

/** Whether the entry can be checked: an unavailable entry has nothing the selection bar acts on. */
const checkable = (item: PlaylistPageEntry): boolean => item.source !== "unavailable";

/** Drag-select's rows: keyed by entry, passing over unavailable ones, the empty note and suggestions. */
const DRAG_ROWS = dragRowsThrough(entryOf, entryKey, checkable);

/**
 * A playlist entry's row: a Library song as the Library shows it, a YT Music
 * entry streamed with the YT Music song's menu, an unsearched entry as any
 * song (it plays, searched as it's about to), an unavailable one dimmed.
 * [inPlaylist] when its menu and swipes can remove it from the playlist shown (a removed song
 * isn't in it, and a playlist Wave doesn't own keeps its songs).
 */
const playlistEntrySong = (item: PlaylistPageEntry, inPlaylist: boolean): SongListEntry => {
  switch (item.source) {
    case "library": {
      const entry = librarySongEntry(item.track);
      return { ...entry, facts: { ...entry.facts, inPlaylist } };
    }
    case "stream":
      return { source: { kind: "ytMusic", song: item.song }, facts: { inPlaylist } };
    case "unsearched":
      return {
        source: { kind: "unsearched", song: item.song },
        facts: {
          streamed: true,
          unsearched: true,
          artistNames: item.song.artists,
          inPlaylist,
        },
      };
    case "unavailable":
      return { source: { kind: "unavailable", song: item.song } };
  }
};

/** A playlist entry's menu, as its kind of song has it; [options]' `playlistItem` is its place. */
const openPlaylistEntryActions = (
  entry: PlaylistPageEntry,
  options: MenuOptions & { readonly playlistItem?: PlaylistPlace | undefined },
): void => {
  if (entry.source === "library") openTrackActions(entry.track, options);
  else if (entry.source === "stream") openYtSongActions(entry.song, options);
  else if (entry.source === "unsearched") openUnsearchedActions(entry.song, options);
  else openUnavailableEntryActions(entry.song, options.playlistItem, options.extraEntries);
};

/** Rows as shown, kept per entry: those the playlist can lose, and those it can't. */
const removableRows = new WeakMap<PlaylistPageEntry, SongListEntry>();
const fixedRows = new WeakMap<PlaylistPageEntry, SongListEntry>();

/**
 * [playlistEntrySong], kept per row as read: the list asks for every row's type and
 * height on each layout, thousands of times over on a long playlist (#842).
 */
const shownEntry = (item: PlaylistPageEntry, removable: boolean): SongListEntry => {
  const rows = removable ? removableRows : fixedRows;
  let shown = rows.get(item);
  if (shown === undefined) {
    shown = playlistEntrySong(item, removable);
    rows.set(item, shown);
  }
  return shown;
};

const NO_MOVES: readonly AccessibilityActionInfo[] = [];

const GONE = { opacity: 0 };
const SHOWN = { opacity: 1 };

/** The grip's target. */
const GRIP_WIDTH = grid.stateCell + CELL * 2;
/** How far the grip's target reaches over the row's end, so the row gives it the state cell alone. */
const GRIP_OVERLAP = CELL * 2;
/** What a row with a grip, shown or not, and its lifted copy leave it. */
const GRIP_ROOM = { accessoryWidth: GRIP_WIDTH - GRIP_OVERLAP } as const;

function GripGlyph({ color }: { color: string }) {
  return (
    <IconGripVertical size={ICON.settings.size} color={color} strokeWidth={ICON.button.stroke} />
  );
}

/** The grip, 48dp of target drawn in the 32dp state cell. */
function Grip({ height, children }: { height: number; children: ReactNode }) {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      className="items-end justify-center"
      style={{ width: GRIP_WIDTH, height, marginLeft: -GRIP_OVERLAP }}
    >
      {children}
    </View>
  );
}

/**
 * The playlist's first song-list item: a route into the song-only add search.
 * Its plus sits on an empty song cover, so the tile keeps the songs' rhythm.
 */
function AddSongsTile({ playlistId }: { playlistId: number }) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const secondary = useThemeColor("secondary");
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={strings.playlists.addSongs}
      onPress={() => router.push(playlistAddSongsPath(currentPath(), playlistId))}
    >
      <View
        className="flex-row items-center"
        style={{ height: twoLineRowHeight(fontScale), gap: CELL * 1.5 }}
      >
        <View
          className="items-center justify-center bg-fill"
          style={{ width: grid.rowCover, height: grid.rowCover }}
        >
          <IconPlus size={ICON.button.size} color={secondary} strokeWidth={ICON.button.stroke} />
        </View>
        <Text variant="subheadline" className="flex-1">
          {strings.playlists.addSongs}
        </Text>
      </View>
    </Press>
  );
}

/**
 * An entry's row with its grip on the right, dragged by it on the UI thread
 * (`useRowDrag`): it steps aside as another passes, and leaves a gap while
 * its lifted copy follows the finger. Memoized: it renders again only when
 * its row, its place or the drag's state for it changes.
 */
const DraggableEntry = memo(function DraggableEntry({
  row,
  rowKey,
  exiting,
  index,
  drag,
  lifted,
  grip,
  arrival,
}: {
  row: ReactElement<SongRowActions>;
  rowKey: string;
  exiting: EntryExitAnimationFunction;
  index: number;
  drag: DragRows;
  lifted: boolean;
  /** The grip shows and drags: not while selecting or finding. */
  grip: boolean;
  arrival: { readonly opacity: SharedValue<number> } | undefined;
}) {
  const secondary = useThemeColor("secondary");
  const { pan, style, seat } = useDraggedRow(drag, rowKey, index, grip);
  const at = usePresence(rowKey, grip);
  const accessory = useMemo(
    () => (
      <GestureDetector gesture={pan}>
        <Grip height={drag.rowHeight}>
          {/* Hidden, not removed, while selecting or finding: the rows keep their width. */}
          {at && (
            <MotionMark at={at}>
              <GripGlyph color={secondary} />
            </MotionMark>
          )}
        </Grip>
      </GestureDetector>
    ),
    [pan, at, secondary, drag.rowHeight],
  );
  return (
    <SeatedRow
      seat={seat}
      exiting={exiting}
      style={[{ height: drag.rowHeight }, lifted ? GONE : (arrival ?? SHOWN), style]}
    >
      {cloneElement(row, { accessory, ...GRIP_ROOM, handleWidth: grip ? GRIP_WIDTH : 0 })}
    </SeatedRow>
  );
});

/** In the songs' place when the playlist has none, with how to add some when it takes them. */
function NoSongs({ canAdd }: { canAdd: boolean }) {
  const { strings } = useLocalisation();
  return (
    <View style={{ paddingTop: CELL * 3, gap: CELL / 2 }}>
      <Text variant="title3">{strings.playlists.noSongsYet}</Text>
      {canAdd && (
        <Text variant="subheadline" tone="secondary">
          {strings.playlists.addSongsHint}
        </Text>
      )}
    </View>
  );
}

type ViewportHandle = import("./PlaylistViewportExperiment").ViewportHandle;
const PlaylistDetailViewport =
  process.env.EXPO_PUBLIC_WAVE_PERF === "1" &&
  process.env.EXPO_PUBLIC_WAVE_NATIVE_PLAYLIST_VIEWPORT === "1"
    ? (require("./PlaylistViewportExperiment") as typeof import("./PlaylistViewportExperiment"))
        .PlaylistDetailViewport
    : null;

/** Why a playlist, or the rest of it, couldn't be read, and what asks again. */
export interface PlaylistQuiet {
  readonly reason: YtQuietReason;
  readonly retry: () => void;
}

/**
 * A playlist's head and songs as its page draws them, whatever they were read from
 * (`PlaylistPageModel`).
 */
export interface PlaylistSongs {
  /** What the playlist allows (Core's `playlistAbilities`): the page offers nothing else. */
  readonly abilities: PlaylistAbilities;
  /** The Library playlist its edits and suggestions go to; null for one Wave doesn't keep. */
  readonly playlistId: number | null;
  readonly context: QueueContext;
  /**
   * The playlist's head (`PlaylistHead`), null when nothing is known of it. An element of its
   * own, so a download's or an import's progress renders it and not the list.
   */
  readonly head: ReactElement | null;
  /** Its songs in the order shown; undefined until read. */
  readonly entries: readonly PlaylistPageEntry[] | undefined;
  /** A summary or incomplete read cannot confirm removal of a checked entry. */
  readonly provisional?: boolean;
  /** Live occurrences missing from the mapped entries still keep their checks. */
  readonly omittedKeys?: readonly string[] | undefined;
  /** They're in the playlist's own order, which a drag changes; false while a sort shows. */
  readonly customOrder: boolean;
  /** The order chosen, by a key of its own; left out where there is only one. */
  readonly sort?: string | undefined;
  /** Sorted by release date: each row shows its year. */
  readonly releaseDates?: PlaylistDates | undefined;
  /**
   * Sorted by a date: the spine's years or months, each with the song it starts on (#2660), none
   * with too few songs to index. Undefined under any other sort.
   */
  readonly spine?: readonly IndexEntry[] | undefined;
  /** A collaborative playlist's members: each row ends with the initial of who added it. */
  readonly members?: readonly CollaborationMember[] | undefined;
  /**
   * Skeleton rows for songs still on their way online: the whole page's, or the rest after those
   * read. Null when none are, and for a playlist kept on the phone, which draws only its own data
   * (docs/spec.md, Fluidity).
   */
  readonly skeletons: "page" | "rest" | null;
  /** A playlist with no songs says so; an invite's preview shows nothing instead. */
  readonly emptyNote: boolean;
  /** The line under the songs when the rest didn't load. */
  readonly restLine: string | null;
  /** Nothing could be read: this takes the songs' place. */
  readonly quiet: PlaylistQuiet | null;
}

/** Skeleton rows while nothing is read yet: enough to fill the screen under the head. */
const PAGE_SKELETON_ROWS = 6;

/** The longest playlist compared song by song as it changes, for the new ones to fade in. */
const ARRIVALS_UP_TO = 500;

const NO_MEMBERS: readonly CollaborationMember[] = [];
const ignoreMenu = (): void => undefined;

const keepYearPosition = { data: true };
const keepRecommendations = {
  data: true,
  shouldRestorePosition: (item: Item) => item === RECOMMENDATIONS,
};
const NO_ITEMS: readonly PlaylistEntryRow[] = [];
const NO_KEYS: readonly string[] = [];
const NO_SPINE: readonly IndexEntry[] = [];
const NO_TOPS: readonly number[] = [];
/** The suggestions' playlist where there is none to suggest for; nothing is read for it. */
const NO_PLAYLIST = -1;

/**
 * Plays the playlist from [startIndex] (or from the top, or shuffled),
 * skipping its unavailable entries (Core's `playlistPlayback`): one tapped
 * says why it doesn't play, as does Play or Shuffle with nothing but
 * unavailable entries, and a YT Music entry tapped with YT Music off. With
 * [ownEntries] (the playlist's page, not its Timeline) the queue knows which
 * entry each song plays (Core's `playlistQueueItems`), so the playing song's
 * menu offers Remove from Playlist.
 */
export const playPlaylistEntries = (
  entries: readonly PlaylistPageEntry[],
  startIndex: number | undefined,
  context: QueueContext,
  {
    ownEntries = false,
    ...options
  }: { readonly shuffle?: boolean; readonly ownEntries?: boolean } = {},
): void => {
  const tapped = startIndex === undefined ? undefined : entries[startIndex];
  if (tapped?.source === "unavailable") {
    explainUnavailable(tapped.song);
    return;
  }
  const own = ownEntries ? keptRows(entries) : undefined;
  void playPlaylist(entries, startIndex, context, {
    ...options,
    contextItems: own === undefined ? undefined : playlistQueueItems(own),
  }).then(showPlayNotice);
};

const showPlayNotice = (notice: string | null): void => {
  if (notice !== null) void showToast(notice);
};

/** Library taps already need the full queue context. Find the occurrence in that same pass. */
const playEntry = (
  order: readonly PlaylistPageEntry[],
  entry: PlaylistPageEntry,
  context: QueueContext,
): void => {
  if (entry.source === "unavailable") return explainUnavailable(entry.song);
  const own = keptRows(order);
  if (own !== undefined) {
    const { startIndex, contextItems } = playlistQueueStart(own, entry);
    void playPlaylist(order, startIndex, context, { contextItems }).then(showPlayNotice);
    return;
  }
  const index = order.lastIndexOf(entry);
  playPlaylistEntries(order, index < 0 ? undefined : index, context, { ownEntries: true });
};

/**
 * A playlist's songs in order, the Library's and YT Music's (streamed, with
 * the YT Music song's menu), on the song list: tap plays the playlist from
 * the song, the grip drags it to a new place (scrolling the list near its
 * edges, saved on release), a swipe runs an entry of its menu as every song
 * row's does (left removes it from the playlist at once, right adds it to
 * the queue), long-press opens its menu. The menu's Select starts selection
 * mode (check cells, taps toggle, a drag over rows checks them; no grip or swiping), whose bar adds
 * Remove from Playlist, for Library and YT Music songs alike. Screen readers
 * get Move up / Move down and the swipes' actions. While selecting, an
 * unavailable entry can't be checked and does nothing.
 *
 * Which of these a playlist offers is its [abilities]' to say: one Wave doesn't own has no grip,
 * Add Songs, Remove or suggestions, and an invite's only shows its songs. While songs come from
 * online, skeleton rows stand for them, and when none could be, a quiet state with Try Again.
 */
export function PlaylistItems({
  abilities,
  playlistId,
  context,
  head,
  entries: items,
  provisional,
  omittedKeys,
  customOrder,
  releaseDates,
  sort,
  spine: datePlaces,
  members: shownMembers,
  skeletons,
  emptyNote,
  restLine,
  quiet,
}: PlaylistSongs) {
  const { strings } = useLocalisation();
  useRenderCost("PlaylistItems");
  const read = items ?? NO_ITEMS;
  const members = shownMembers ?? NO_MEMBERS;
  const bottomInset = useChromeInset();
  const fill = useThemeColor("fill");
  const secondary = useThemeColor("secondary");
  const placeOf = useCallback(
    (item: PlaylistPageEntry): PlaylistPlace | undefined =>
      abilities.remove && playlistId !== null && item.itemId !== undefined
        ? { playlistId, itemId: item.itemId }
        : undefined,
    [abilities.remove, playlistId],
  );

  // The owner's last edit, shown until the store's next read replaces `items`.
  const [edit, setEdit] = useState<{
    readonly base: readonly PlaylistPageEntry[];
    readonly order: readonly PlaylistPageEntry[];
  } | null>(null);
  const order = edit !== null && edit.base === read ? edit.order : read;
  const setOrder = useCallback(
    (next: (current: readonly PlaylistPageEntry[]) => readonly PlaylistPageEntry[]) =>
      setEdit((previous) => ({
        base: read,
        order: next(previous !== null && previous.base === read ? previous.order : read),
      })),
    [read],
  );
  const tracksOf = useCallback(
    (selected: readonly PlaylistPageEntry[]): ActionItems => ({
      kind: "track",
      items: selected.flatMap((item): TrackItem[] =>
        item.source === "library"
          ? [{ song: item.track, playlistItem: placeOf(item) }]
          : item.source === "stream"
            ? [{ ytSong: item.song, playlistItem: placeOf(item) }]
            : item.source === "unsearched"
              ? [{ unsearched: item.song, playlistItem: placeOf(item) }]
              : [],
      ),
    }),
    [placeOf],
  );
  // What a native row's menu acts on (#2252): its song in its place; an unavailable entry has none.
  const menuTargetOf = useCallback(
    (item: PlaylistPageEntry): ActionItems | null => {
      const target = tracksOf([item]);
      return target.items.length === 0 ? null : target;
    },
    [tracksOf],
  );
  const selectable = useMemo(
    () => selectableRows(order, entryKey, checkable, omittedKeys),
    [order, omittedKeys],
  );
  const listSelection = useListSelection({
    items: selectable,
    reconcile:
      playlistId !== null &&
      items !== undefined &&
      !provisional &&
      skeletons === null &&
      order === items
        ? selectable.retain
        : undefined,
    keyOf: entryKey,
    target: tracksOf,
  });
  const list = useRef<LegendListRef>(null);
  const nativeRows =
    PlaylistDetailViewport !== null &&
    drawsNativeRows({
      abilities,
      entries: items,
      releaseDates,
      spine: datePlaces,
      members: shownMembers,
    });
  const find = useFindInLegendList(list, order, entryText, true, false, !nativeRows);
  const [viewportHeight, setViewportHeight] = useState(0);
  // The rows shown: the whole playlist, or the songs the query finds, in playlist order.
  const { found, shown } = find;
  const reorderable = found === null && customOrder && abilities.reorder;
  const selecting = listSelection.selecting;
  const orderRef = useRef(order);
  useLayoutEffect(() => {
    orderRef.current = order;
  });

  const reorder = useCallback(
    (fromIndex: number, toIndex: number): boolean => {
      // A narrowed list has no places to move to.
      if (!reorderable) return false;
      const current = orderRef.current;
      const item = current[fromIndex];
      if (
        item?.itemId === undefined ||
        playlistId === null ||
        toIndex === fromIndex ||
        toIndex < 0 ||
        toIndex >= current.length
      )
        return false;
      setOrder(() => moveItem(current, fromIndex, toIndex));
      void movePlaylistItem(playlistId, item.itemId, toIndex);
      return true;
    },
    [reorderable, setOrder, playlistId],
  );

  // The rows start under the head (the Find field and the playlist's head).
  const [lead, setLead] = useState(0);
  const { fontScale, height: windowHeight, width: windowWidth } = useWindowDimensions();
  const rowHeight = twoLineRowHeight(fontScale);
  // Filtered rows cannot be dragged. Keep the full order until dragging resumes.
  const draggable = abilities.reorder && !nativeRows;
  const keys = draggable ? selectable.reorderKeys() : NO_KEYS;
  const { drag, rowDrag, liftedStyle, height, scroll, scrollRef } = useRowDrag({
    list,
    keys,
    rowHeight,
    bottomInset,
    lead,
    scrollFloor: 0,
    // Find in Playlist waits above the head until the list is pulled down (unless it's pinned).
    initialScroll: find.initialOffset,
    counter: "playlist",
    onDrop: (_key, from, to) => void reorder(from, to),
  });
  // The cover leaves the spine little room under the head, so it goes up with it.
  const spine = useSpineEntries(datePlaces ?? NO_SPINE, list, { scroll });
  const pill = useGoToSuggestionsPill(scrollRef);
  // The native list (#2252) keeps Find's place itself; the title's Go Up scrolls it as it would
  // Legend List.
  const viewport = useRef<ViewportHandle>(null);
  const nativeList = useMemo(
    () => ({
      getState: () => ({ scroll: viewport.current?.offset() ?? 0, scrollLength: viewportHeight }),
      scrollToOffset: ({ offset, animated }: { offset: number; animated?: boolean }) =>
        viewport.current?.scrollToOffset(offset, animated === true),
    }),
    [viewportHeight],
  );
  const titleList = useMemo(
    (): RefObject<ScrollableList | null> => ({
      current: nativeRows
        ? nativeList
        : {
            getState: () => list.current?.getState() ?? { scroll: 0, scrollLength: 0 },
            scrollToOffset: (params) => list.current?.scrollToOffset(params),
          },
    }),
    [nativeRows, nativeList],
  );

  // Recommendations hold their screen position only while some of them are in sight: an Add
  // grows the list above them without pushing them down, and someone reading the rows above
  // (the footer out of sight) sees nothing move.
  const recommendationsTop = useSharedValue(Number.POSITIVE_INFINITY);
  const [anchored, setAnchored] = useState(false);
  // Stores: the section and the pill hear where it is without a render of the list.
  const [sectionSight] = useState(() => makeExternalStore<number | null>(null));
  const [pillShown] = useState(() => makeExternalStore<PlaylistPillShown | null>(null));
  // The title's scroll is a tap's: it keeps Go to Suggestions for its wait, and ends the song's
  // pill, which Go to Suggestions would follow as the song comes into sight on the way up.
  const { tapped, wentToSong } = pill;
  const goingUp = useCallback(() => {
    const now = pillShown.get();
    if (now === "songUp" || now === "songDown") wentToSong();
    else tapped();
  }, [pillShown, tapped, wentToSong]);
  useCompactTitleList({ list: titleList, find, scroll, onGoUp: goingUp });
  const placeChanged = useCallback(
    (place: ReturnType<typeof playlistSuggestionsPlace>, at: number) => {
      const inSight = place === "inSight";
      setAnchored(inSight);
      sectionSight.set(inSight ? at : null);
    },
    [sectionSight],
  );
  const place = useDerivedValue(
    () =>
      playlistSuggestionsPlace({
        top: recommendationsTop.get(),
        scroll: scroll.get(),
        listHeight: height.get(),
        bottomInset,
      }),
    [bottomInset],
  );
  useAnimatedReaction(
    () => place.get(),
    (now, previous) => {
      // Stamped here: the JS thread may be busy when it hears, and its wait is what's measured.
      if (now !== previous) scheduleOnRN(placeChanged, now, Date.now());
    },
    [placeChanged],
  );
  // Where the playing song's rows are (#2661), which `PlaylistPill` follows. Only the native list
  // needs them in a render, for its marks.
  const songTops = useSharedValue(NO_TOPS);
  const songTopsNow = useRef(NO_TOPS);
  const [markedTops, setMarkedTops] = useState(NO_TOPS);
  const placeSong = useCallback(
    (tops: readonly number[]) => {
      songTopsNow.current = tops;
      songTops.set(tops);
      if (nativeRows) setMarkedTops(tops);
    },
    [songTops, nativeRows],
  );
  const setPillShown = useCallback(
    (shows: PlaylistPillShown | null) => pillShown.set(shows),
    [pillShown],
  );
  useAnimatedReaction(
    () => {
      const away = playingSongAway({
        tops: songTops.get(),
        rowHeight,
        listHeight: height.get(),
        bottomInset,
        scroll: scroll.get(),
      });
      return playlistPillShown(pill.phase.get(), away?.direction ?? null, place.get());
    },
    (now, previous) => {
      if (now !== previous) scheduleOnRN(setPillShown, now);
    },
    [bottomInset, rowHeight, setPillShown],
  );
  // Suggestions come from YouTube Music radios: with YT Music off there are none.
  const ytMusic = useYtMusicEnabled();
  const recommending =
    abilities.suggestions && ytMusic && items !== undefined && found === null && !selecting;
  const suggestions = usePlaylistSuggestionsVisit(
    playlistId ?? NO_PLAYLIST,
    recommending,
    sectionSight,
    items === undefined ? undefined : keptRows(items),
  );
  // Kept here, not in the section: the list recycles it away while it's out of sight.
  const recommendationSelection = usePlaylistRecommendationsSelection(suggestions);
  const endRecommendationSelection = recommendationSelection.end;
  useEffect(() => {
    if (!recommending) endRecommendationSelection();
  }, [recommending, endRecommendationSelection]);
  const suggestionsTop = lead + shown.length * rowHeight;
  // Under the screen, it waits for the flight that opens the page: the first frame is what shows.
  const flight = usePageFlight();
  const landed = useFlightLanded(flight);
  // The least the page draws over its songs.
  const above =
    useOverlayHeaderHeight() +
    (find.pinned ? FIND_FIELD_HEIGHT : 0) +
    leastPlaylistHead(windowWidth) +
    (abilities.addSongs && playlistId !== null ? rowHeight : 0);
  const footReady = landed || above + shown.length * rowHeight < windowHeight;
  const { rows: openingRows, release } = useFlightRows(
    flight,
    above,
    // Under the songs, the quiet state and the suggestions.
    shown.length + 2,
    () => rowHeight,
  );
  useLayoutEffect(() => {
    // Before the head's height is known the section's place would read too high, as in sight.
    recommendationsTop.set(recommending && lead > 0 ? suggestionsTop : Number.POSITIVE_INFINITY);
  }, [recommendationsTop, recommending, lead, suggestionsTop]);

  // A section never mounted counts as one row, and the list won't scroll past what it counts.
  const sectionMeasured = useRef(false);
  const onSectionLayout = useCallback(() => {
    sectionMeasured.current = true;
  }, []);
  const reduceMotion = useReducedMotion();
  // Legend keeps the position component for the lifetime of a recycled cell. Let it
  // move only for Find or a song removed or put back, never for a drag or an anchored insertion
  // above suggestions.
  const screen = useScreenSight();
  const filtering = useSharedValue(false);
  const previousMatches = useRef({ found, count: order.length });
  useLayoutEffect(() => {
    const before = previousMatches.current;
    previousMatches.current = { found, count: order.length };
    const edited =
      skeletons === null &&
      !anchored &&
      before.count !== order.length &&
      before.count > 0 &&
      order.length > 0;
    const changed = before.found !== found || edited;
    const duration = motionDuration(MOTION_MS.skipIn);
    const moving =
      duration > 0 && changed && !reduceMotion && !nativeRows && drag === null && screen.visible();
    filtering.set(moving);
    if (!moving) return;
    const timer = setTimeout(() => filtering.set(false), duration);
    return () => clearTimeout(timer);
  }, [found, order.length, skeletons, anchored, filtering, reduceMotion, nativeRows, drag, screen]);
  const keepsYear = releaseDates !== undefined && !(anchored && recommending);
  const firstInSight = useCallback(() => {
    const at = list.current?.getState();
    const first: Item | undefined = at?.data[at.start];
    return first === undefined ? undefined : itemKey(first);
  }, []);
  const exitMatch = useCallback(
    (frame: ExitAnimationsValues) => {
      "worklet";
      return filtering.get() ? leaveContent(frame) : { initialValues: {}, animations: {} };
    },
    [filtering],
  );
  const moveMatch = useCallback<LayoutAnimationFunction>(
    (frame) => {
      "worklet";
      return filtering.get() ? rowTransition(frame) : { initialValues: {}, animations: {} };
    },
    [filtering],
  );
  const followed = useMemo(
    () => ({
      sort,
      reorders: true,
      anchor: keepsYear ? firstInSight : undefined,
      moves: moveMatch,
    }),
    [sort, keepsYear, firstInSight, moveMatch],
  );
  const goToSuggestions = () => {
    const handle = list.current;
    if (handle === null) return;
    pill.tapped();
    const { scroll: from, scrollLength } = handle.getState();
    const going = goToSuggestionsScroll({
      top: suggestionsTop,
      scroll: from,
      listHeight: scrollLength,
      reduceMotion,
    });
    if (sectionMeasured.current) {
      void handle.scrollToOffset(going);
      return;
    }
    // Its real height replaces this on mounting; the native list takes the room in a frame.
    handle.setItemSize(itemKey(RECOMMENDATIONS), {
      width: 0,
      height: suggestionsSectionHeight(fontScale),
    });
    void afterPaint().then(() => list.current?.scrollToOffset(going));
  };

  const goToSong = () => {
    const handle = titleList.current;
    if (handle === null) return;
    const { scroll: from, scrollLength } = handle.getState();
    const view = { rowHeight, listHeight: scrollLength, bottomInset, scroll: from };
    const song = playingSongAway({ ...view, tops: songTopsNow.current });
    if (song === null) return;
    pill.wentToSong();
    void handle.scrollToOffset(
      playingSongScroll({
        ...view,
        top: song.top,
        floor: find.pinned ? 0 : find.openingOffset,
        reduceMotion,
      }),
    );
  };
  const pillProps = {
    shown: pillShown,
    hidden: found !== null || selecting || drag !== null,
    entries: order,
    playlistId,
    lead,
    rowHeight,
    onPlaces: placeSong,
    visit: suggestions,
    bottom: bottomInset,
    onSong: goToSong,
  };

  const onRemove = useCallback(
    (item: PlaylistPageEntry): Promise<boolean> | undefined => {
      if (playlistId === null || item.itemId === undefined) return undefined;
      setOrder((current) => current.filter((row) => row.itemId !== item.itemId));
      // A write that failed is read again too, which lists the entry as it was.
      return removePlaylistItems(playlistId, [item.itemId]).then(
        () => true,
        (error: unknown) => {
          console.warn("[wave] Couldn't remove from the playlist", error);
          return false;
        },
      );
    },
    [setOrder, playlistId],
  );

  // No songs yet, once they're all in.
  const noSongs = emptyNote && skeletons === null && restLine === null;
  const data = useMemo((): readonly Item[] => {
    if (items === undefined) return [];
    if (noSongs && found === null && order.length === 0)
      return recommending ? [EMPTY, RECOMMENDATIONS] : [EMPTY];
    return recommending ? [...shown, RECOMMENDATIONS] : shown;
  }, [items, shown, noSongs, found, order.length, recommending]);
  // Keep the index when selection hides suggestions. Find has its own subset.
  const occurrence = useMemo(
    () =>
      draggable && shown === order && order.length > 0 ? occurrenceLookup(order, keys) : undefined,
    [draggable, shown, order, keys],
  );
  const rowLookup = useMemo(
    () =>
      occurrence && recommending
        ? (key: string) => (key === RECOMMENDATIONS.kind ? RECOMMENDATIONS : occurrence(key))
        : occurrence,
    [occurrence, recommending],
  );
  // Songs as they come from online, or as one is added, fade in. Those kept on the phone are
  // there at once, or, read too late for the first frame, all come in together.
  const late = useLateContent(items !== undefined || skeletons !== null);
  const { arrivalOf: joins } = useRowArrivals(data, itemKey, {
    orderedKeys: draggable && data === order ? keys : undefined,
    arrives:
      found === null &&
      data.length <= ARRIVALS_UP_TO &&
      (items !== undefined || skeletons !== null),
  });
  const arrivalOf = useCallback((key: string) => joins(key) ?? late, [joins, late]);
  // The section's rows follow their own selection, which the list hears through this.
  const listExtra = useMemo(
    () => ({ drag, recommendations: recommendationSelection, arrivalOf }),
    [drag, recommendationSelection, arrivalOf],
  );
  const rowOf = useCallback(
    (entry: PlaylistPageEntry) => shownEntry(entry, abilities.remove),
    [abilities.remove],
  );
  const song = useCallback(
    (item: Item) => {
      const entry = entryOf(item);
      return entry === null ? null : rowOf(entry);
    },
    [rowOf],
  );
  const selection = useMemo(
    (): SongListSelection<Item> => ({
      selecting,
      isChecked: (item) => {
        const entry = entryOf(item);
        return entry !== null && listSelection.isChecked(entry);
      },
      toggle: (item) => {
        const entry = entryOf(item);
        if (entry !== null && checkable(entry)) listSelection.toggle(entry);
      },
      start: (item) => {
        const entry = entryOf(item);
        if (entry !== null && checkable(entry)) listSelection.start(entry);
      },
      checkable: DRAG_ROWS.canCheck,
    }),
    [selecting, listSelection],
  );
  // Drag-select (A3): only the edges scroll during a drag. The grip hides
  // then (`decorateRow`), and rows don't swipe, so neither competes with the drag.
  const dragSelect = useDragSelect({
    list,
    scroll: { scrollRef, scroll },
    data,
    ...DRAG_ROWS,
    selection: listSelection,
    // Selecting never pulls Find in Playlist into view: the edge stops where the field hides.
    scrollFloor: found === null && !find.pinned ? find.openingOffset : 0,
  });
  useDragSelectPreview({
    rows: data,
    keyOf: DRAG_ROWS.keyOf,
    start: selection.start,
    selection: listSelection,
    ready: shown.length > 0 && abilities.songActions,
  });
  const count = shown.length;
  const moves = useMemo(
    () => ({
      up: { name: "moveUp", label: strings.playlists.moveUp },
      down: { name: "moveDown", label: strings.playlists.moveDown },
    }),
    [strings],
  );
  const rowActions = useCallback(
    (_item: Item, index: number): readonly AccessibilityActionInfo[] =>
      selecting || !reorderable
        ? NO_MOVES
        : [...(index > 0 ? [moves.up] : []), ...(index < count - 1 ? [moves.down] : [])],
    [selecting, reorderable, count, moves],
  );
  const { dates, typed } = releaseDates ?? {};
  /** Who added [item], as its row and its lifted copy show it. */
  const adderOf = useCallback(
    (item: Item | undefined): Partial<SongRowActions> | null => {
      const entry = item === undefined ? null : entryOf(item);
      const adder = entry === null ? null : entryAdder(entry.addedBy, members);
      return adder && { addedByInitial: adder.initial, addedByPhotoUrl: adder.photoUrl };
    },
    [members],
  );
  const decorateRow = useCallback(
    (row: ReactElement, item: Item, index: number) => {
      const key = itemKey(item);
      const entry = entryOf(item);
      const adder = adderOf(item);
      if (adder !== null) row = cloneElement(row as ReactElement<SongRowActions>, adder);
      if (dates && typed && entry) {
        const dated = entryReleaseSong(entry);
        const year = releaseSongDate(dated, dates, typed)?.slice(0, 4);
        row = cloneElement(row as ReactElement<{ secondLine: string }>, {
          secondLine: year ? `${dated.artist} · ${year}` : dated.artist,
        });
      }
      // No grip, nor its room, in a playlist whose songs can't be moved, or beside the date
      // spine: a sorted playlist can't be dragged, and the spine takes that room.
      if (!abilities.reorder || spine.show)
        return (
          <Animated.View exiting={exitMatch} style={arrivalOf(key)}>
            {row}
          </Animated.View>
        );
      return (
        <DraggableEntry
          row={row as ReactElement<SongRowActions>}
          exiting={exitMatch}
          rowKey={key}
          index={index}
          drag={rowDrag}
          lifted={drag?.key === key}
          grip={!selecting && reorderable}
          arrival={arrivalOf(key)}
        />
      );
    },
    [
      abilities.reorder,
      spine.show,
      rowDrag,
      drag,
      selecting,
      reorderable,
      dates,
      typed,
      adderOf,
      exitMatch,
      arrivalOf,
    ],
  );
  const renderSlot = useCallback(
    ({ item }: { item: Item }) =>
      "kind" in item ? (
        item.kind === "empty" ? (
          <Animated.View style={arrivalOf(EMPTY.kind)}>
            <NoSongs canAdd={abilities.addSongs} />
          </Animated.View>
        ) : playlistId === null ? null : (
          <Animated.View onLayout={onSectionLayout} style={arrivalOf(RECOMMENDATIONS.kind)}>
            <PlaylistRecommendations
              playlistId={playlistId}
              items={keptRows(read) ?? NO_ITEMS}
              visit={suggestions}
              selection={recommendationSelection}
              sectionSight={sectionSight}
            />
          </Animated.View>
        )
      ) : null,
    [
      abilities.addSongs,
      onSectionLayout,
      playlistId,
      read,
      suggestions,
      recommendationSelection,
      sectionSight,
      arrivalOf,
    ],
  );

  const swipe = useCallback(
    (item: Item, action: RowMenuAction) => {
      const entry = entryOf(item);
      if (entry === null) return;
      const playlistItem = placeOf(entry);
      if (entry.source === "library")
        runTrackSwipe({ kind: "track", items: [{ song: entry.track, playlistItem }] }, action);
      else if (entry.source === "stream") runYtSongSwipe(entry.song, action, { playlistItem });
      else if (entry.source === "unsearched")
        runTrackSwipe({ kind: "track", items: [{ unsearched: entry.song, playlistItem }] }, action);
      // An unavailable entry's only swipe is Remove from Playlist (`onSongRemove`).
    },
    [placeOf],
  );
  const menu = useCallback(
    (item: Item, options: MenuOptions) => {
      const entry = entryOf(item);
      if (entry === null) return;
      // In a collaborative playlist the menu names who added the song.
      const adder = entryAdder(entry.addedBy, members);
      openPlaylistEntryActions(entry, {
        ...options,
        playlistItem: placeOf(entry),
        ...(adder === null
          ? {}
          : {
              extraEntries: [
                ...(options.extraEntries ?? []),
                {
                  action: "addedBy" as const,
                  label: strings.collaborativePage.addedBy(adder.name),
                  onPress: () => {},
                },
              ],
            }),
      });
    },
    [members, placeOf, strings],
  );

  const onPlay = useCallback(
    (item: Item) => {
      if (!abilities.songActions) return;
      const entry = entryOf(item);
      if (entry !== null) playEntry(order, entry, context);
    },
    [abilities.songActions, order, context],
  );
  const onSongRemove = useCallback(
    (item: Item) => {
      const entry = entryOf(item);
      return entry === null ? undefined : onRemove(entry);
    },
    [onRemove],
  );
  const onRowAction = useCallback(
    (item: Item, name: string) => {
      const entry = entryOf(item);
      const index = entry === null ? -1 : orderRef.current.indexOf(entry);
      if (index < 0) return;
      if (name === "moveUp") reorder(index, index - 1);
      else if (name === "moveDown") reorder(index, index + 1);
    },
    [reorder],
  );
  const contentContainerStyle = useMemo(
    () => ({
      paddingHorizontal: grid.margin,
      // Under the last row, room for the Go to Suggestions pill too.
      paddingBottom: bottomInset + (recommending ? FLOATING_PILL_ROOM : 0),
      minHeight: find.minHeight,
    }),
    [bottomInset, recommending, find.minHeight],
  );
  const { onHeadLayout } = spine;
  const listHeader = useMemo(
    () => (
      <CompactTitleHead
        onLayout={(event) => {
          setLead(event.nativeEvent.layout.height);
          onHeadLayout(event);
        }}
      >
        <FindHead
          find={find}
          header={
            quiet === null ? (
              head
            ) : (
              <>
                {head}
                <QuietState offline={quiet.reason === "offline"} retry={quiet.retry} />
              </>
            )
          }
          // Songs still on their way may match: no "No songs match" until they're all in.
          allRead={skeletons === null}
          of="playlist"
        />
        {abilities.addSongs && playlistId !== null && found === null && (
          <MotionSlot>{!selecting && <AddSongsTile playlistId={playlistId} />}</MotionSlot>
        )}
      </CompactTitleHead>
    ),
    [onHeadLayout, find, head, quiet, skeletons, abilities.addSongs, found, selecting, playlistId],
  );
  const nativeItems = nativeRows ? keptRows(shown) : undefined;
  if (PlaylistDetailViewport && nativeItems !== undefined && playlistId !== null) {
    // One native list (#2252): the head, the rows and Recommendations scroll as one, with no
    // scroll view around it. Its offset reaches the title and the pill only when it crosses the
    // head's, the suggestions' or the playing song's marks, or settles.
    const step = 8;
    const marks = [
      ...Array.from({ length: Math.ceil(lead / step) + 1 }, (_, at) => at * step),
      ...(recommending
        ? Array.from(
            { length: Math.ceil(viewportHeight / (step * 3)) + 1 },
            (_, at) => Math.max(0, suggestionsTop - viewportHeight) + at * step * 3,
          )
        : []),
      ...playingSongMarks({
        tops: markedTops,
        rowHeight,
        listHeight: viewportHeight,
        bottomInset,
      }),
    ];
    return (
      <FindFrame find={find} of="playlist">
        <View
          className="flex-1"
          onLayout={(event) => {
            const measured = event.nativeEvent.layout.height;
            setViewportHeight(measured);
            height.set(measured);
          }}
        >
          <PlaylistDetailViewport
            handle={viewport}
            restoreKey={"playlist:" + playlistId}
            initialOffset={find.initialOffset}
            minHeight={find.minHeight}
            marks={marks}
            onOffset={(offset) => scroll.set(offset)}
            onScrollState={pill.scrollState}
            head={<View style={{ paddingHorizontal: grid.margin }}>{listHeader}</View>}
            foot={
              <View
                style={{
                  paddingHorizontal: grid.margin,
                  paddingBottom: bottomInset + (recommending ? FLOATING_PILL_ROOM : 0),
                }}
              >
                {recommending && !footReady && (
                  <View style={{ height: suggestionsSectionHeight(fontScale) }} />
                )}
                {recommending && footReady && (
                  <PlaylistRecommendations
                    playlistId={playlistId}
                    items={keptRows(read) ?? NO_ITEMS}
                    visit={suggestions}
                    selection={recommendationSelection}
                    sectionSight={sectionSight}
                  />
                )}
              </View>
            }
            entryOf={rowOf}
            menuTargetOf={menuTargetOf}
            onSongSwipe={swipe}
            onSongRemove={onSongRemove}
            query={find.query}
            selection={listSelection}
            onMove={reorder}
            key={playlistId}
            items={nativeItems}
            finding={found !== null}
            reorderable={reorderable}
            onAction={(entry, action) => {
              if (action === "open") onPlay(entry);
              else if (action === "select") selection.start(entry);
              else if (action === "more") menu(entry, { onSelect: () => selection.start(entry) });
              else if (reorderable && (action === "moveUp" || action === "moveDown"))
                onRowAction(entry, action);
            }}
          />
          <PlaylistPill
            {...pillProps}
            onSuggestions={() => {
              pill.tapped();
              void viewport.current?.scrollToFoot(!reduceMotion);
            }}
          />
        </View>
      </FindFrame>
    );
  }
  return (
    <FindFrame find={find} of="playlist">
      <View
        className="flex-1 overflow-hidden"
        onLayout={(event) => height.set(event.nativeEvent.layout.height)}
      >
        <SongList
          animated
          ref={list}
          refScrollView={scrollRef}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          scrollEnabled={drag === null}
          scrollEventThrottle={16}
          className="flex-1"
          stagedRows
          openingRows={openingRows}
          onScrollBeginDrag={release}
          motion={followed}
          data={data}
          keyExtractor={itemKey}
          rowLookup={rowLookup}
          song={song}
          context={context}
          selection={selection}
          dragSelect={abilities.songActions ? dragSelect : undefined}
          // A found song plays the whole playlist from its own place in it.
          onPlay={onPlay}
          onMenu={abilities.songActions ? menu : ignoreMenu}
          onSongSwipe={abilities.songActions ? swipe : undefined}
          onSongRemove={abilities.remove ? onSongRemove : undefined}
          spine={found === null ? spine : undefined}
          rowActions={rowActions}
          onRowAction={onRowAction}
          decorateRow={decorateRow}
          renderSlot={renderSlot}
          slotType={slotType}
          slotSize={slotSize}
          extraData={listExtra}
          alwaysRender={drag === null ? undefined : { keys: [drag.key] }}
          maintainVisibleContentPosition={
            anchored && recommending
              ? keepRecommendations
              : keepsYear
                ? keepYearPosition
                : undefined
          }
          lifted={
            drag === null
              ? null
              : {
                  key: drag.key,
                  style: [
                    {
                      height: rowHeight,
                      left: grid.margin,
                      right: grid.margin,
                      backgroundColor: fill,
                    },
                    liftedStyle,
                  ],
                  decorated: {
                    ...adderOf(data.find((item) => itemKey(item) === drag.key)),
                    ...GRIP_ROOM,
                    accessory: (
                      <Grip height={rowHeight}>
                        <GripGlyph color={secondary} />
                      </Grip>
                    ),
                  },
                }
          }
          contentContainerStyle={contentContainerStyle}
          initialScrollOffset={find.initialScrollOffset}
          ListHeaderComponent={listHeader}
          ListFooterComponent={
            skeletons === "page" ? (
              <TrackSkeletons count={PAGE_SKELETON_ROWS} />
            ) : skeletons === "rest" ? (
              <TrackSkeletons />
            ) : restLine !== null ? (
              <QuietFooter line={restLine} retry={null} />
            ) : null
          }
        />
        <PlaylistPill {...pillProps} onSuggestions={goToSuggestions} />
      </View>
    </FindFrame>
  );
}
