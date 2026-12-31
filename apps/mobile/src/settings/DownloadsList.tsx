import { motionDuration, useReducedMotion } from "@/motion/motionDuration";
import { useLegendListRef } from "@/lib/legendListRef";
import { Text } from "@/components/Text";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { MotionMark, usePresence } from "@/motion/MotionPresence";
import { enterContent, leaveContent, MotionSlot } from "@/motion/MotionSlot";
import { rowTransition } from "@/motion/rowTransition";
import {
  downloadListRows,
  downloadRunGroupLine,
  downloadRunLines,
  failedDownloadRows,
  MOTION_MS,
  queuedDownloadsSummary,
  reorderShift,
  sameQueuedDownload,
  wifiWaitLine,
  type DownloadGroup,
  type DownloadHeaderRow,
  type DownloadListRow,
  type DownloadRunCounts,
  type FailedListRow,
  type QueuedDownload,
  type WaitingSongRow,
} from "@wave/core";
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactElement,
  type ReactNode,
} from "react";
import { View, type AccessibilityActionEvent } from "react-native";
import type { usePanGesture } from "react-native-gesture-handler";
import Animated, {
  LayoutAnimationConfig,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type LayoutAnimationFunction,
} from "react-native-reanimated";

import { CELL, grid } from "@/catalog/grid";
import { usePreviewBarRoom } from "@/chrome/previewBarRoom";
import { Hairline } from "@/catalog/Hairline";
import { glide, REORDER_HANDLE_ROOM, ReorderHandle } from "@/components/RowReorder";
import { TextButton } from "@/components/TextButton";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { DownloadRunPanel, RunBar } from "@/settings/DownloadRunPanel";
import { DownloadSongRow } from "@/settings/DownloadSongRow";
import {
  DOWNLOAD_ROW_ESTIMATE,
  useDownloadsDrag,
  useDragGrip,
  type DownloadDrag,
  type DownloadRowDrag,
} from "@/settings/downloadsDrag";
import { SECTION_GAP, SettingsSectionHeading } from "@/settings/SettingsPage";
import {
  FailedDownloadRow,
  FailedGroupHeader,
  FailedSectionHeader,
} from "@/settings/FailedDownloadsSection";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { DownloadGroupControls } from "@/ytmusic/DownloadGroupControls";
import { journal } from "@/ytmusic/downloadJournal";
import { useDownloadRun } from "@/ytmusic/downloadRun";
import { useDownloadingList, useQueuedDownloadLine } from "@/ytmusic/downloadingRows";
import { cancelQueuedDownload, useFailedDownloads } from "@/ytmusic/YtDownloads";
import { useYoutubePauseNotice } from "@/ytmusic/youtubeThrottle";

type Grip = ReturnType<typeof usePanGesture>;
/** A row's handle: one to drag it by, one only drawn (a lifted copy), or room for one. */
type Handle = Grip | "drawn" | "room";

/** Screen readers' Move up / Move down, for a row that has a place above or below it. */
const moveActions = (index: number, count: number) => [
  ...(index > 0 ? [{ name: "moveUp", label: currentLocalisation().strings.settings.moveUp }] : []),
  ...(index < count - 1
    ? [{ name: "moveDown", label: currentLocalisation().strings.settings.moveDown }]
    : []),
];

/**
 * A row's Move up / Move down, as a callback that stays the same while the row's place and
 * its list change under it (so a memoised row needn't render again for it).
 */
const useMoveAction = (index: number, move: (from: number, to: number) => void) => {
  const latest = useRef({ index, move });
  useLayoutEffect(() => {
    latest.current = { index, move };
  });
  return useCallback((event: AccessibilityActionEvent) => {
    const { index: from, move: moveNow } = latest.current;
    if (event.nativeEvent.actionName === "moveUp") moveNow(from, from - 1);
    if (event.nativeEvent.actionName === "moveDown") moveNow(from, from + 1);
  }, []);
};

function HandleSlot({ handle }: { handle: Handle }) {
  if (handle === "room") return <View style={{ width: REORDER_HANDLE_ROOM }} />;
  return <ReorderHandle gesture={handle === "drawn" ? undefined : handle} />;
}

/** "Waiting for Wi-Fi · 12 songs" at the top of the list while Download only on Wi-Fi holds songs (#1502). */
function WifiWaitLine() {
  const { strings } = useLocalisation();
  const jobs = useSyncExternalStore(journal.subscribe, journal.get);
  const line = wifiWaitLine(jobs, strings);
  const reduced = useReducedMotion();
  return (
    <LayoutAnimationConfig skipEntering>
      {line !== null && (
        <Animated.View
          entering={reduced ? undefined : enterContent}
          exiting={reduced ? undefined : leaveContent}
        >
          <Text
            accessibilityLiveRegion="polite"
            variant="subheadline"
            tone="secondary"
            className="mb-1"
          >
            {line}
          </Text>
        </Animated.View>
      )}
    </LayoutAnimationConfig>
  );
}

/** Two group headers show the same name, line and Pause or Resume. */
const sameGroupLine = (a: DownloadGroup<NativeYtSong>, b: DownloadGroup<NativeYtSong>) =>
  a.name === b.name && a.line === b.line && a.paused === b.paused;

/** Two groups' run counts are the same (or both absent). */
const sameRunCounts = (a: DownloadRunCounts | undefined, b: DownloadRunCounts | undefined) =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.done === b.done &&
    a.failed === b.failed &&
    a.left === b.left &&
    a.total === b.total);

/**
 * One song on its way: its artwork, title and artists, the progress line its row shows
 * elsewhere, Cancel until it's saving to the Library, and a waiting song's drag handle (one
 * downloading now has room for it instead, so the Cancels line up). A row only renders again
 * when its song, place or Cancel changed, or its own progress line (which it follows itself,
 * `useQueuedDownloadLine`), not on another song's progress tick (#1441).
 */
const QueuedDownloadRow = memo(
  function QueuedDownloadRow({
    queued,
    covers,
    handle,
    index = 0,
    count = 1,
    onAccessibilityAction,
  }: {
    queued: QueuedDownload<NativeYtSong>;
    covers: boolean;
    handle: Handle;
    /** A waiting song's place in its group, for Move up / Move down. */
    index?: number;
    count?: number;
    onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
  }) {
    const { strings } = useLocalisation();
    const { song, cancel } = queued;
    const line = useQueuedDownloadLine(queued);
    const cancelAt = usePresence(queued.id, cancel !== null);
    return (
      <DownloadSongRow
        song={song}
        covers={covers}
        line={line}
        accessibilityActions={onAccessibilityAction === undefined ? [] : moveActions(index, count)}
        onAccessibilityAction={onAccessibilityAction}
      >
        {cancelAt !== undefined && (
          <MotionMark at={cancelAt} fades>
            <TextButton
              label={strings.settings.cancel}
              onPress={() => cancelQueuedDownload(queued)}
            />
          </MotionMark>
        )}
        <HandleSlot handle={handle} />
      </DownloadSongRow>
    );
  },
  (before, after) =>
    before.covers === after.covers &&
    sameQueuedDownload(before.queued, after.queued) &&
    before.handle === after.handle &&
    before.index === after.index &&
    before.count === after.count &&
    before.onAccessibilityAction === after.onAccessibilityAction,
);

/**
 * A group's header: the playlist, album or mix its songs are from (or Songs), its run's counts
 * and bar ([progress], Core's `downloadRunProgress`; how many are left without one), and the
 * handle that drags the whole group, its waiting songs with it. A group whose songs have all
 * started has nothing to move: no handle (room for one, so the counts line up) and no Move up /
 * Move down.
 */
function DownloadGroupHeader({
  group,
  progress,
  handle,
  index = 0,
  count = 1,
  onAccessibilityAction,
}: {
  group: DownloadGroup<NativeYtSong>;
  progress: DownloadRunCounts | undefined;
  handle: Handle;
  index?: number;
  count?: number;
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
}) {
  const { language } = useLocalisation();
  const reduced = useReducedMotion();
  const line =
    progress === undefined ? group.line : downloadRunGroupLine(progress, language, group.paused);
  return (
    <View>
      <View className="flex-row items-center" style={{ gap: CELL * 1.5, paddingTop: CELL }}>
        <View
          className="flex-1 flex-row items-baseline"
          style={{ gap: CELL * 1.5 }}
          accessible
          accessibilityRole="header"
          accessibilityLabel={`${group.name}, ${line}`}
          accessibilityActions={moveActions(index, count)}
          onAccessibilityAction={onAccessibilityAction}
        >
          <Text
            verbatim={group.origin?.kind === "playlist"}
            numberOfLines={1}
            variant="body"
            weight={600}
            className="flex-1"
          >
            {group.name}
          </Text>
          <Text variant="footnote" tone="secondary" tabular>
            {line}
          </Text>
        </View>
        <HandleSlot handle={handle} />
      </View>
      <DownloadGroupControls group={group.key} compact />
      <LayoutAnimationConfig skipEntering>
        {progress !== undefined && (
          <Animated.View
            entering={reduced ? undefined : enterContent}
            style={{ paddingTop: CELL, paddingBottom: CELL / 2 }}
          >
            <RunBar fraction={downloadRunLines(progress).fraction} />
          </Animated.View>
        )}
      </LayoutAnimationConfig>
      <Hairline />
    </View>
  );
}

/**
 * A row stepping aside while what it's part of is passed: a song by another song of its group
 * ([index]: its place among them), a group's header or song by another group ([index]: its
 * group's place among the groups that move).
 */
function SteppingAside({
  index,
  rowDrag: { from, to, step },
  children,
}: {
  index: number;
  rowDrag: DownloadRowDrag;
  children: ReactNode;
}) {
  const aside = useSharedValue(0);
  useAnimatedReaction(
    () => {
      const dragged = from.get();
      return dragged === -1
        ? null
        : reorderShift({ index, from: dragged, to: to.get() }) * step.get();
    },
    (shift, before) => {
      if (shift === before) return;
      // A row the list mounts under the drag is already where it stands aside.
      aside.set(
        shift === null || before === null
          ? (shift ?? 0)
          : withTiming(shift, glide(MOTION_MS.rowRemoval)),
      );
    },
  );
  // Read with the drag itself: a drop puts every row back in the frame the new order renders.
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: from.get() === -1 ? 0 : aside.get() }],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** A dragged row's place in the list (a dragged group's songs too): hidden, as its lifted copy moves. */
const LIFTED = { opacity: 0 } as const;

/** [content], stepping aside as [stepsAs] when that's a place, else as it is. */
function MaybeSteppingAside({
  stepsAs,
  rowDrag,
  children,
}: {
  stepsAs: number | null;
  rowDrag: DownloadRowDrag;
  children: ReactElement;
}) {
  return stepsAs === null ? (
    children
  ) : (
    <SteppingAside index={stepsAs} rowDrag={rowDrag}>
      {children}
    </SteppingAside>
  );
}

/**
 * A waiting song, dragged by its handle within its group, never into another. A plain view,
 * except while a song of its group, or a group, is dragged past it.
 */
const WaitingDownloadRow = memo(
  function WaitingDownloadRow({
    row,
    covers,
    lifted,
    stepsAs,
    rowDrag,
    moveSong,
  }: {
    row: WaitingSongRow<NativeYtSong>;
    covers: boolean;
    /** Being dragged, or its group is: the lifted copy shows instead. */
    lifted: boolean;
    /** The place it steps aside as while another song of its group, or a group, is dragged; else null. */
    stepsAs: number | null;
    rowDrag: DownloadRowDrag;
    moveSong: (groupKey: string, from: number, to: number) => void;
  }) {
    const view = useRef<ComponentRef<typeof View>>(null);
    const grip = useDragGrip(rowDrag, { kind: "song", key: row.key, groupKey: row.groupKey }, view);
    const onAccessibilityAction = useMoveAction(row.index, (from, to) =>
      moveSong(row.groupKey, from, to),
    );
    const content = (
      <View ref={view} collapsable={false} style={lifted ? LIFTED : undefined}>
        <QueuedDownloadRow
          queued={row.queued}
          covers={covers}
          handle={grip}
          index={row.index}
          count={row.count}
          onAccessibilityAction={onAccessibilityAction}
        />
      </View>
    );
    return (
      <MaybeSteppingAside stepsAs={stepsAs} rowDrag={rowDrag}>
        {content}
      </MaybeSteppingAside>
    );
  },
  (before, after) =>
    before.covers === after.covers &&
    before.lifted === after.lifted &&
    before.stepsAs === after.stepsAs &&
    before.rowDrag === after.rowDrag &&
    before.moveSong === after.moveSong &&
    before.row.key === after.row.key &&
    before.row.groupKey === after.row.groupKey &&
    before.row.index === after.row.index &&
    before.row.count === after.row.count &&
    sameQueuedDownload(before.row.queued, after.row.queued),
);

/**
 * A header of a group with waiting songs: its handle drags the whole group among the others,
 * which step aside for it (its songs hidden in place while its lifted header moves).
 */
const MovableGroupHeader = memo(
  function MovableGroupHeader({
    row,
    progress,
    lifted,
    steps,
    rowDrag,
    moveGroup,
  }: {
    row: DownloadHeaderRow<NativeYtSong>;
    progress: DownloadRunCounts | undefined;
    lifted: boolean;
    /** Another group is being dragged. */
    steps: boolean;
    rowDrag: DownloadRowDrag;
    moveGroup: (from: number, to: number) => void;
  }) {
    const view = useRef<ComponentRef<typeof View>>(null);
    const grip = useDragGrip(
      rowDrag,
      { kind: "group", key: row.key, groupKey: row.group.key },
      view,
    );
    const onAccessibilityAction = useMoveAction(row.index, moveGroup);
    return (
      <MaybeSteppingAside stepsAs={steps ? row.index : null} rowDrag={rowDrag}>
        <View ref={view} collapsable={false} style={lifted ? LIFTED : undefined}>
          <DownloadGroupHeader
            group={row.group}
            progress={progress}
            handle={grip}
            index={row.index}
            count={row.count}
            onAccessibilityAction={onAccessibilityAction}
          />
        </View>
      </MaybeSteppingAside>
    );
  },
  (before, after) =>
    before.lifted === after.lifted &&
    before.steps === after.steps &&
    before.rowDrag === after.rowDrag &&
    before.moveGroup === after.moveGroup &&
    before.row.key === after.row.key &&
    before.row.index === after.row.index &&
    before.row.count === after.row.count &&
    sameGroupLine(before.row.group, after.row.group) &&
    sameRunCounts(before.progress, after.progress),
);

/** The header of a group whose songs have all started: nothing to drag. */
const StartedGroupHeader = memo(
  function StartedGroupHeader({
    group,
    progress,
  }: {
    group: DownloadGroup<NativeYtSong>;
    progress: DownloadRunCounts | undefined;
  }) {
    return <DownloadGroupHeader group={group} progress={progress} handle="room" />;
  },
  (before, after) =>
    sameGroupLine(before.group, after.group) && sameRunCounts(before.progress, after.progress),
);

/** The dragged row as it lifts over the list: on the fill colour, under the finger. */
function LiftedCopy({
  drag,
  rows,
  covers,
  groupProgress,
}: {
  drag: DownloadDrag;
  rows: readonly DownloadListRow<NativeYtSong>[];
  covers: boolean;
  groupProgress: ReadonlyMap<string, DownloadRunCounts>;
}) {
  const row = rows.find((each) => each.key === drag.key);
  if (row === undefined || row.kind === "downloading" || row.kind === "startedHeader") return null;
  return row.kind === "header" ? (
    <DownloadGroupHeader
      group={row.group}
      progress={groupProgress.get(row.group.key)}
      handle="drawn"
    />
  ) : (
    <QueuedDownloadRow queued={row.queued} covers={covers} handle="drawn" />
  );
}

/**
 * A failed row, fading in when Show Failures brings it ([arrives]) and out as it's retried,
 * removed or collapsed. One scrolled to is simply there.
 */
function FailedPlace({ arrives, children }: { arrives: () => boolean; children: ReactElement }) {
  const reduced = useReducedMotion();
  const [fades] = useState(arrives);
  return (
    <Animated.View
      entering={fades && !reduced ? enterContent : undefined}
      exiting={reduced ? undefined : leaveContent}
    >
      {children}
    </Animated.View>
  );
}

/** A row of the page's list: the songs on their way (and their groups), then the failed section. */
type PageRow = DownloadListRow<NativeYtSong> | FailedListRow<NativeYtSong>;

const keyOf = (row: PageRow) => row.key;
const typeOf = (row: PageRow) => row.kind;

/**
 * Settings › Downloads as one virtualized list (as the Library's song lists are): [header]
 * (the download settings) above, then the Downloading section (Core's `downloadingList`), the
 * songs downloading now first, then the waiting ones grouped by the playlist, album or mix
 * they were asked from, in queue order, under how many of each there are; then the failed
 * songs, collapsed to a count until shown, then grouped by why they failed.
 * Groups and songs, waiting or failed, are rows of the list (Core's `downloadListRows`,
 * `failedDownloadRows`), so only the rows around the screen are mounted however long the
 * queue is or however many failed. Dragging a group's header
 * changes which group downloads first; dragging a song changes its order in its group (Core's
 * `moveDownloadGroup` / `moveDownloadInGroup`, which the journal then runs; `downloadsDrag.ts`).
 */
export function DownloadsList({ header }: { header: ReactElement }) {
  const { strings } = useLocalisation();
  const list = useDownloadingList();
  const run = useDownloadRun();
  // The Look preview bar floats at the bottom: the last row scrolls clear of it.
  const previewBarRoom = usePreviewBarRoom();
  const groupProgress = run.progress.groups;
  const failed = useFailedDownloads();
  const [failedShown, setFailedShown] = useState(false);
  const failedShownAt = useRef(Number.NEGATIVE_INFINITY);
  const toggleFailed = useCallback(() => {
    failedShownAt.current = performance.now();
    setFailedShown((shown) => !shown);
  }, []);
  const failedArrives = useCallback(
    () => performance.now() - failedShownAt.current < motionDuration(MOTION_MS.tabSwitch),
    [],
  );
  // With YT Music off Wave asks YouTube for nothing, covers included.
  const covers = useYtMusicEnabled();
  const rows = useMemo(() => downloadListRows(list), [list]);
  const failedRows = useMemo(
    () => failedDownloadRows(failed, { expanded: failedShown, compact: true }, strings),
    [failed, failedShown, strings],
  );
  const pageRows = useMemo<readonly PageRow[]>(
    () => (failedRows.length === 0 ? rows : [...rows, ...failedRows]),
    [rows, failedRows],
  );
  const summary = useMemo(() => queuedDownloadsSummary(list.counts, strings), [list, strings]);
  const pauseNotice = useYoutubePauseNotice();
  const listRef = useLegendListRef();
  const { drag, rowDrag, moveSong, moveGroup, liftedStyle, scrollRef, container, onLayout } =
    useDownloadsDrag({ list, rows, listRef });

  const renderItem = useCallback(
    ({ item }: { item: PageRow }) => {
      if (item.kind === "failedHeader") {
        return <FailedSectionHeader row={item} failed={failed} onToggle={toggleFailed} />;
      }
      if (item.kind === "failedGroup")
        return (
          <FailedPlace arrives={failedArrives}>
            <FailedGroupHeader row={item} first={item === failedRows[1]} />
          </FailedPlace>
        );
      if (item.kind === "failedSong") {
        return (
          <FailedPlace arrives={failedArrives}>
            <FailedDownloadRow failed={item.failed} covers={covers} />
          </FailedPlace>
        );
      }
      if (item.kind === "downloading") {
        return <QueuedDownloadRow queued={item.queued} covers={covers} handle="room" />;
      }
      if (item.kind === "startedHeader") {
        return (
          <StartedGroupHeader group={item.group} progress={groupProgress.get(item.group.key)} />
        );
      }
      const groupDragged = drag?.kind === "group" ? drag.groupKey : null;
      if (item.kind === "header") {
        return (
          <MovableGroupHeader
            row={item}
            progress={groupProgress.get(item.group.key)}
            lifted={drag?.key === item.key}
            steps={groupDragged !== null && groupDragged !== item.group.key}
            rowDrag={rowDrag}
            moveGroup={moveGroup}
          />
        );
      }
      const ownGroupDragged = groupDragged === item.groupKey;
      const stepsAs =
        drag?.kind === "song" && drag.groupKey === item.groupKey && drag.key !== item.key
          ? item.index
          : groupDragged !== null && !ownGroupDragged
            ? item.groupIndex
            : null;
      return (
        <WaitingDownloadRow
          row={item}
          covers={covers}
          lifted={drag?.key === item.key || ownGroupDragged}
          stepsAs={stepsAs}
          rowDrag={rowDrag}
          moveSong={moveSong}
        />
      );
    },
    [
      covers,
      drag,
      rowDrag,
      moveSong,
      moveGroup,
      failed,
      failedRows,
      toggleFailed,
      failedArrives,
      groupProgress,
    ],
  );
  // Legend List renders a row again only when its item or extraData changes.
  const rowState = useMemo(
    () => ({ covers, drag, failed, groupProgress }),
    [covers, drag, failed, groupProgress],
  );

  const reduced = useReducedMotion();
  // The transition stays on the list: taking it off or putting it on mounts every row again (#3358).
  const slides = !reduced && drag === null && summary === null && failedRows.length > 0;
  const sliding = useSharedValue(slides);
  useLayoutEffect(() => sliding.set(slides), [sliding, slides]);
  const moveRow = useCallback<LayoutAnimationFunction>(
    (frame) => {
      "worklet";
      return sliding.get() ? rowTransition(frame) : { initialValues: {}, animations: {} };
    },
    [sliding],
  );
  const listHeader = (
    <View>
      {header}
      <MotionSlot active={drag === null}>
        {summary !== null && (
          <View style={{ paddingTop: SECTION_GAP }}>
            <SettingsSectionHeading>{strings.settings.downloading}</SettingsSectionHeading>
            <WifiWaitLine />
            <DownloadRunPanel run={run} summary={summary} pauseNotice={pauseNotice} />
            <Hairline />
          </View>
        )}
      </MotionSlot>
    </View>
  );

  return (
    <View
      ref={container}
      collapsable={false}
      className="flex-1"
      onLayout={(event) => onLayout(event.nativeEvent.layout.height)}
    >
      <AnimatedLegendList
        itemLayoutAnimation={moveRow}
        ref={listRef}
        refScrollView={scrollRef}
        className="flex-1"
        data={pageRows}
        keyExtractor={keyOf}
        getItemType={typeOf}
        renderItem={renderItem}
        extraData={rowState}
        estimatedItemSize={DOWNLOAD_ROW_ESTIMATE}
        recycleItems={false}
        // The dragged row stays mounted however far auto-scroll takes the list: its handle holds the drag.
        alwaysRender={drag === null ? undefined : { keys: [drag.key] }}
        scrollEnabled={drag === null}
        scrollEventThrottle={16}
        contentContainerStyle={{
          // Legend List passes this style straight to a div on web, where paddingHorizontal is ignored.
          paddingLeft: grid.margin,
          paddingRight: grid.margin,
          paddingBottom: SECTION_GAP + previewBarRoom,
        }}
        ListHeaderComponent={listHeader}
      />
      {drag !== null && (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute top-0 bg-fill"
          style={[{ left: grid.margin, right: grid.margin }, liftedStyle]}
        >
          <LiftedCopy drag={drag} rows={rows} covers={covers} groupProgress={groupProgress} />
        </Animated.View>
      )}
    </View>
  );
}
