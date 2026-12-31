import Animated, { useAnimatedStyle } from "react-native-reanimated";

import { useFlightHeading, useFlightProgress } from "@/motion/FlightLayer";
import { FlightStage } from "@/motion/flightScene";
import { usePageFlight } from "@/motion/pageFlight";
import { historyShownAt } from "@/stats/dayPath";
import { useListScroll } from "@/lib/useListScroll";
import { useLocalisation } from "@/localisation/localisation";
import {
  ICON,
  MOTION_MS,
  UNKNOWN_SONG_TITLE,
  catalogueOf,
  formatTime,
  hasFindQuery,
  historyMonthOf,
  listDuration,
  listeningHistoryDays,
  listeningHistoryRowState,
  snapshotSongVideoId,
  withOpacity,
  type AppLanguage,
  type ListeningHistoryRowState,
  type RowMenuAction,
} from "@wave/core";
import type { LegendListRef } from "@legendapp/list/react-native";
import IconClockPin from "@tabler/icons-react-native/IconClockPin";
import { useLocalSearchParams } from "expo-router";
import {
  cloneElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { ActivityIndicator, Keyboard, useWindowDimensions, View } from "react-native";
import { Text } from "@/components/Text";

import { grid, CELL } from "@/catalog/grid";
import { BACKDROP, useChromeInset } from "@/chrome/chrome";
import { IconButton } from "@/components/IconButton";
import { TextButton } from "@/components/TextButton";
import { Crossfade } from "@/motion/Crossfade";
import { MotionPresence } from "@/motion/MotionPresence";
import { MotionSlot } from "@/motion/MotionSlot";
import { MotionTint } from "@/motion/MotionSwap";
import { HistoryMonthSelector } from "@/library/HistoryMonthSelector";
import type { ListeningHistoryRow } from "@wave/client/db/listeningHistory";
import { FindFrame, FindHead, useFindInLegendList } from "@/library/FindInPlaylist";
import { HistoryDayHead } from "@/library/HistoryDayHead";
import { useDragSelectPreview } from "@/library/dragSelectPreview";
import { historyArtwork } from "@/library/historyArtwork";
import { removePlaysWithUndo } from "@/library/removedPlays";
import { openHistoryAt } from "@/library/routes";
import { useListeningHistory } from "@/library/useListeningHistory";
import { useSightedStore } from "@/lib/screenSight";
import { useScreenContent } from "@/lib/screenTiming";
import { openTrackActions } from "@/playback/ActionsMenu";
import { unavailableStreamedVideos } from "@/playback/PlayHistory";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { openYtSongActions } from "@/ytmusic/YtSongActions";
import { playYtSongs, playSongs } from "@/playback/actions";
import { playRankedSongs } from "@/playback/snapshotSongs";
import { historyTarget } from "@/settings/historySelection";
import {
  historyDayHandoff,
  pinnedHistoryDay,
  suppressHistoryDayHeading,
} from "@/settings/historyDayHandoff";
import { useSwipeSettings } from "@/settings/swipeActions";
import { SettingsEditorScreen } from "@/settings/SettingsPage";
import { SelectionChrome } from "@/selection/SelectionChrome";
import { useListSelection } from "@/selection/useListSelection";
import { mixedSongEntry, runMixedSongSwipe, type ListedSong } from "@/songs/mixedSongs";
import { SongList, type SongListProps } from "@/songs/SongList";
import type { SongRowActions } from "@/songs/SongRow";
import type { SongListEntry } from "@/songs/songListSources";
import { useThemeColor } from "@/theme/useThemeColor";

// The database filters history; this empty list reuses Find's field placement and scroll restoration.
const NO_LOCAL_ROWS: readonly never[] = [];
const noLocalText = () => null;

const HISTORY_CONTEXT = { kind: "history", id: null } as const;
/** How far the page rises as the day that opened it gives way. */
const RISE = CELL * 3;
/** How long the play Go to this moment opens at stays tinted. */
const MOMENT_TINT_MS = 3000;

type Row =
  | {
      readonly kind: "day";
      readonly key: string;
      readonly title: string;
      /** When its latest play started. */
      readonly time: number;
    }
  | {
      readonly kind: "play";
      readonly key: string;
      readonly play: ListeningHistoryRow;
      readonly dayKey: string;
    };

const rowKey = (row: Row): string => row.key;
type PlayRow = Extract<Row, { kind: "play" }>;
const isPlay = (row: Row): row is PlayRow => row.kind === "play";
/** Every play can be checked, one whose song is gone too: the bar's Remove takes it out. */
const checkable = isPlay;
const historyRowsTarget = (selected: readonly Row[]) =>
  historyTarget(selected.filter(isPlay).map((row) => row.play));
const slotType = (row: Row): string => row.kind;
/** Day headings size themselves. */
const slotSize = (): undefined => undefined;
/** Rows leaving or coming back above those in sight move the scroll with them. */
const KEEP_PLACE = { data: true } as const;
const REMOVE_ACTION = "removeFromHistory";
const removeRow = (row: Row): Promise<boolean> | undefined =>
  isPlay(row) ? removePlaysWithUndo([row.play.id]) : undefined;
/** Opens the full history at the play [id], over the page it was asked from. */
const goToPlay = (id: number): void => {
  Keyboard.dismiss();
  openHistoryAt(id);
};
/** [play]'s song as its own row has it: the Library's, else its stream; null once it's gone. */
const songOf = ({ song, streamedSong }: ListeningHistoryRow): ListedSong | null =>
  song !== null
    ? { source: "library", track: song }
    : streamedSong !== null
      ? { source: "stream", song: streamedSong }
      : null;
const swipeSong = (row: Row, action: RowMenuAction): void => {
  const song = isPlay(row) ? songOf(row.play) : null;
  if (song !== null) runMixedSongSwipe(song, action);
};

/** [play] as its row state reads it: a play saved with no title has no song to search for. */
const searchedPlay = (play: ListeningHistoryRow): ListeningHistoryRow =>
  play.snapshot.title === UNKNOWN_SONG_TITLE ? { ...play, songId: null } : play;

/**
 * A removed song with no video as a ranking's snapshot song (Core's `snapshotSongVideoId`):
 * a tap searches YouTube Music for it, plays the match and stores its video on the song.
 */
const snapshotRow = (play: ListeningHistoryRow, songId: number) =>
  ({
    source: "stream",
    song: {
      videoId: snapshotSongVideoId(songId),
      title: play.snapshot.title,
      artists: play.snapshot.artist === "" ? [] : [play.snapshot.artist],
      album: play.snapshot.album,
      durationMs: play.durationMs,
      artworkUrl: play.snapshot.artworkUrl ?? null,
      explicit: false,
      albumId: null,
    },
  }) as const;

/**
 * A play as the song row shows it: the title and artist it was played as,
 * its start time in place of the length, no star or playing mark. A removed
 * song is dimmed and its stream replays while it can; with neither, a tap
 * searches YouTube Music for it (`playRankedSongs`), and with no song to
 * search for it does nothing, but it swipes and, while [selecting], checks as any play.
 */
const historyEntry = (
  play: ListeningHistoryRow,
  state: ListeningHistoryRowState,
  language: AppLanguage,
  selecting: boolean,
): SongListEntry => {
  const { snapshot, song } = play;
  const listed = songOf(play);
  const cover = {
    videoId: play.videoId ?? (play.songId == null ? undefined : snapshotSongVideoId(play.songId)),
    album: snapshot.album,
  };
  return {
    source: {
      kind: "history",
      id: play.id,
      trackId: song === null ? undefined : String(song.id),
      title:
        snapshot.title === UNKNOWN_SONG_TITLE
          ? catalogueOf(language).listeningHistory.unknownSong
          : snapshot.title,
      ...cover,
      artist: snapshot.artist,
      durationMs: song?.durationMs ?? null,
      explicit: song?.explicit ?? false,
      artwork: historyArtwork(play, state.replays === "stream"),
      missing: state.missing,
      unavailable: state.unavailable,
      disabled: state.disabled && !selecting,
    },
    state: {
      playing: false,
      starred: false,
      remoteArtwork: true,
      trailingLabel: formatTime(language, play.startedAt),
    },
    // A missing song shows its download as it goes.
    facts: song === null ? undefined : { missing: song.path === null },
    play: { song: listed === null ? null : mixedSongEntry(listed) },
  };
};

/**
 * Counted plays, including streamed songs and saved rows for songs that have
 * since left. Opened with `at` (a search result's Go to this moment), the
 * full history centred on that play, above the search it came from.
 */
export default function ListeningHistoryScreen() {
  const { language, strings } = useLocalisation();
  const { at, month } = useLocalSearchParams<{ at?: string; month?: string }>();
  const around = at === undefined || !/^\d+$/.test(at) ? undefined : Number(at);
  const monthEnd = month === undefined ? undefined : historyMonthOf(Number(month)).end;
  const { height } = useWindowDimensions();
  const list = useRef<LegendListRef>(null);
  const find = useFindInLegendList(list, NO_LOCAL_ROWS, noLocalText, true);
  const { listProps } = useListScroll(find.initialOffset);
  const searching = hasFindQuery(find.query);
  const {
    rows: plays,
    noMatches,
    months,
    newer,
    older,
    loading,
    error,
    loadMore,
    loadNewer,
    refresh,
    keepsPlace,
  } = useListeningHistory(find.query, around, () => (list.current?.getState().start ?? 0) > 0);
  useScreenContent(!loading || plays.length > 0);
  const bottom = useChromeInset();
  const accent = useThemeColor("accent");
  // Followed once for the list: whether each removed song's stream can still play.
  const ytMusic = useYtMusicEnabled();
  const refused = useSightedStore(
    unavailableStreamedVideos.subscribe,
    unavailableStreamedVideos.get,
  );
  const stateOf = (play: ListeningHistoryRow) =>
    listeningHistoryRowState(searchedPlay(play), ytMusic, refused, true);
  const showMonths = plays.length > 0 && months.length > 0;
  const rows = useMemo(() => {
    const days = listeningHistoryDays(plays, undefined, language, !showMonths);
    return days.flatMap<Row>((day, index) => {
      // Find and either page edge may have only part of a day.
      const partial = searching || (newer && index === 0) || (older && index === days.length - 1);
      const duration = partial
        ? null
        : listDuration(
            day.plays.reduce((sum, play) => sum + play.listenedMs, 0),
            strings.library,
          );
      return [
        {
          kind: "day",
          key: `day:${day.key}`,
          title: duration === null ? day.title : `${day.title} · ${duration}`,
          time: day.plays[0]!.startedAt,
        },
        ...day.plays.map((play): Row => ({
          kind: "play",
          key: `play:${play.id}`,
          play,
          dayKey: `day:${day.key}`,
        })),
      ];
    });
  }, [plays, language, showMonths, searching, newer, older, strings.library]);
  // Selecting checks plays: the same song played twice is two rows, and the bar acts on it once.
  const checkableRows = useMemo(() => rows.filter(checkable), [rows]);
  // A checked play stays checked while a search hides it (every play loaded on this screen).
  const [seen] = useState(() => new Map<string, Row>());
  for (const row of checkableRows) seen.set(row.key, row);
  const lookup = useCallback((key: string) => seen.get(key), [seen]);
  const listSelection = useListSelection({
    items: checkableRows,
    keyOf: rowKey,
    target: historyRowsTarget,
    lookup,
  });
  const selection = useMemo(() => ({ ...listSelection, checkable }), [listSelection]);
  const { selecting } = listSelection;
  useDragSelectPreview({
    rows: checkableRows,
    keyOf: rowKey,
    start: listSelection.start,
    selection: listSelection,
    ready: checkableRows.length > 0,
  });
  // The swipe is TalkBack's Remove from History too; with swipes off, the row offers it itself.
  const swipes = useSwipeSettings().enabled;
  const removeLabel = strings.itemActions.labels[REMOVE_ACTION];
  const rowActions = useMemo(() => {
    const actions = [{ name: REMOVE_ACTION, label: removeLabel }];
    return swipes || selecting ? undefined : () => actions;
  }, [swipes, selecting, removeLabel]);
  // Keep anchoring the month's first day even when the latest play is removed. If the
  // month disappears altogether, the next older day takes its place until Undo.
  const initialScrollIndex = useMemo(() => {
    if (around === undefined || searching) return undefined;
    if (monthEnd !== undefined) {
      const index = rows.findIndex((row) => row.kind === "day" && row.time < monthEnd);
      return index < 0 ? undefined : { index, viewPosition: 0 };
    }
    const index = rows.findIndex((row) => row.kind === "play" && row.play.id === around);
    return index < 0 ? undefined : { index, viewPosition: 0.5 };
  }, [around, searching, monthEnd, rows]);
  const headingIndex = monthEnd === undefined ? -1 : (initialScrollIndex?.index ?? -1);
  // Legend measures every row from the anchor down. Only a short tail can need the extra space:
  // even the smallest day heading has four cells of padding.
  const shortTail = headingIndex >= 0 && (rows.length - headingIndex) * 4 * CELL < height;
  const opening = around !== undefined && !searching && loading && plays.length === 0;
  /** The play Go to this moment opened at; a month opens at a day instead. */
  const moment = monthEnd === undefined ? around : undefined;
  const [tinted, setTinted] = useState(moment);
  const [visibleMonth, setVisibleMonth] = useState<{ query: string; start: number }>();
  const [visibleDay, setVisibleDay] = useState<{ query: string; key: string }>();
  const lastMonth = useRef(visibleMonth);
  const lastDay = useRef(visibleDay);
  const firstRow = useRef<string | undefined>(undefined);
  const onFirstVisibleItemChanged = useCallback<
    NonNullable<SongListProps<Row>["onFirstVisibleItemChanged"]>
  >(
    ({ item }) => {
      firstRow.current = item.key;
      const start = historyMonthOf(item.kind === "day" ? item.time : item.play.startedAt).start;
      if (lastMonth.current?.query !== find.query || lastMonth.current.start !== start) {
        lastMonth.current = { query: find.query, start };
        setVisibleMonth(lastMonth.current);
      }
      const key = historyDayHandoff(item);
      if (
        key !== undefined &&
        (lastDay.current?.query !== find.query || lastDay.current.key !== key)
      ) {
        lastDay.current = { query: find.query, key };
        setVisibleDay(lastDay.current);
      }
    },
    [find.query],
  );
  const first = rows[headingIndex] ?? rows[0];
  const shownMonth =
    visibleMonth?.query === find.query
      ? visibleMonth.start
      : ((first === undefined
          ? months[0]?.start
          : historyMonthOf(first.kind === "day" ? first.time : first.play.startedAt).start) ?? 0);
  const firstDayKey = first === undefined ? undefined : historyDayHandoff(first);
  const dayAtVisiblePosition = pinnedHistoryDay(
    rows,
    visibleDay?.query === find.query ? visibleDay.key : firstDayKey,
    searching,
  );
  const pinnedDay = dayAtVisiblePosition ?? pinnedHistoryDay(rows, firstDayKey, searching);
  useEffect(() => {
    if (tinted === undefined || opening) return;
    const timer = setTimeout(() => setTinted(undefined), MOMENT_TINT_MS);
    return () => clearTimeout(timer);
  }, [tinted, opening]);
  // The day a calendar's square opened: its date lights once the list under it is there.
  const flight = usePageFlight();
  const landed = useFlightHeading(flight) === "rest" && !opening;
  const openedDay = useMemo(() => {
    const play =
      flight === "" ? undefined : rows.find((row) => isPlay(row) && row.play.id === around);
    return play !== undefined && isPlay(play) ? play.dayKey : undefined;
  }, [flight, rows, around]);
  const [litDay, setLitDay] = useState<string>();
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- After the commit that drew the date: one first drawn lit wouldn't light up.
    if (landed) setLitDay(openedDay);
  }, [landed, openedDay]);
  const progress = useFlightProgress(flight, 1);
  const shows = useAnimatedStyle(() => {
    const shown = historyShownAt(progress.get());
    return { opacity: shown, transform: [{ translateY: (1 - shown) * RISE }] };
  });
  const placeKept = keepsPlace || (around !== undefined && !searching);
  const firstInSight = useCallback(() => firstRow.current, []);
  // Two buttons per play and label, shown and not, kept so its row isn't drawn again.
  const goToMoment = strings.listeningHistory.goToMoment;
  const offersMoment = searching && !selecting;
  const [momentButtons] = useState(() => new Map<string, ReactNode>());
  const decorateRow = useCallback(
    (row: ReactElement, item: Row): ReactNode => {
      if (item.kind !== "play") return row;
      const { id } = item.play;
      const kept = `${offersMoment}:${goToMoment}:${id}`;
      let button = momentButtons.get(kept);
      if (button === undefined) {
        button = (
          <MotionPresence shown={offersMoment} owner={id} space={grid.upNextCell}>
            <IconButton
              icon={IconClockPin}
              iconSize={ICON.settings.size}
              strokeWidth={ICON.settings.stroke}
              size={grid.upNextCell}
              tone="secondary"
              label={goToMoment}
              onPress={() => goToPlay(id)}
            />
          </MotionPresence>
        );
        momentButtons.set(kept, button);
      }
      // Always there, so a search opens the button's place in the rows already drawn.
      const play = cloneElement(row as ReactElement<SongRowActions>, {
        accessory: button,
        accessoryWidth: offersMoment ? grid.upNextCell : 0,
      });
      if (id !== moment) return play;
      const lit = id === tinted && !searching;
      const wash = lit ? withOpacity(accent, 0.16) : undefined;
      return (
        <View
          style={{
            backgroundColor: wash,
            marginHorizontal: -grid.margin,
            paddingHorizontal: grid.margin,
          }}
        >
          <MotionTint color={wash} swapKey={lit ? "moment" : "none"} />
          {play}
        </View>
      );
    },
    [searching, offersMoment, momentButtons, goToMoment, moment, tinted, accent],
  );

  return (
    <View className="flex-1 bg-background">
      <FlightStage flight={flight} />
      <View nativeID={BACKDROP.settings} collapsable={false} className="flex-1">
        <Animated.View className="flex-1" style={shows}>
          <SettingsEditorScreen page="history">
            <FindFrame find={find} of="history">
              <Crossfade
                swapKey={opening ? "opening" : "list"}
                duration={MOTION_MS.tabSwitch}
                style={{ flex: 1 }}
              >
                {opening ? (
                  <ActivityIndicator style={{ paddingVertical: CELL * 2 }} />
                ) : (
                  <>
                    {showMonths && <HistoryMonthSelector months={months} shown={shownMonth} />}
                    {pinnedDay !== undefined && !searching && (
                      <MotionSlot swapKey={pinnedDay.key}>
                        <HistoryDayHead
                          title={pinnedDay.title}
                          first
                          lit={pinnedDay.key === litDay ? litDay : undefined}
                        />
                      </MotionSlot>
                    )}
                    <SongList
                      {...listProps}
                      ref={list}
                      initialScrollOffset={find.initialScrollOffset}
                      initialScrollIndex={initialScrollIndex}
                      anchoredEndSpace={shortTail ? { anchorIndex: headingIndex } : undefined}
                      maintainVisibleContentPosition={placeKept ? KEEP_PLACE : undefined}
                      ListHeaderComponent={
                        <>
                          <FindHead
                            find={find}
                            of="history"
                            header={null}
                            allRead={false}
                            lead={
                              newer && !searching ? (
                                <ActivityIndicator style={{ paddingVertical: CELL * 2 }} />
                              ) : null
                            }
                          />
                          <MotionSlot>
                            {(noMatches ||
                              (!searching && !loading && !error && plays.length === 0)) && (
                              <Text
                                variant="body"
                                tone="secondary"
                                style={{ paddingTop: CELL * 3 }}
                              >
                                {searching
                                  ? strings.library.noMatch.history
                                  : strings.listeningHistory.empty}
                              </Text>
                            )}
                          </MotionSlot>
                        </>
                      }
                      onFirstVisibleItemChanged={onFirstVisibleItemChanged}
                      keyboardShouldPersistTaps="handled"
                      keyboardDismissMode="on-drag"
                      className="flex-1"
                      data={rows}
                      keyExtractor={rowKey}
                      motion={{ query: find.query, anchor: placeKept ? firstInSight : undefined }}
                      song={(row) =>
                        row.kind === "play"
                          ? historyEntry(row.play, stateOf(row.play), language, selecting)
                          : null
                      }
                      context={HISTORY_CONTEXT}
                      selection={selection}
                      onSongSwipe={swipeSong}
                      onSongRemove={removeRow}
                      rowActions={rowActions}
                      onRowAction={(row) => void removeRow(row)}
                      renderSlot={({ item, index }) =>
                        item.kind === "day" && !suppressHistoryDayHeading(item, pinnedDay?.key) ? (
                          <HistoryDayHead
                            title={item.title}
                            first={index === 0}
                            lit={item.key === litDay ? litDay : undefined}
                          />
                        ) : null
                      }
                      slotType={slotType}
                      slotSize={slotSize}
                      decorateRow={decorateRow}
                      extraData={`${tinted}:${litDay}`}
                      onPlay={(row) => {
                        if (row.kind !== "play") return;
                        const { song, streamedSong } = row.play;
                        if (song !== null) void playSongs([song], 0, HISTORY_CONTEXT);
                        else if (streamedSong !== null && stateOf(row.play).replays === "stream")
                          void playYtSongs([streamedSong], 0, HISTORY_CONTEXT);
                        else if (stateOf(row.play).replays === "search" && row.play.songId !== null)
                          void playRankedSongs(
                            [snapshotRow(row.play, row.play.songId)],
                            0,
                            HISTORY_CONTEXT,
                          );
                      }}
                      onMenu={(row, options) => {
                        if (row.kind !== "play") return;
                        const { song, streamedSong } = row.play;
                        if (song !== null) openTrackActions(song, options);
                        else if (streamedSong !== null) openYtSongActions(streamedSong, options);
                      }}
                      contentContainerStyle={{
                        paddingHorizontal: grid.margin,
                        paddingBottom: bottom,
                        minHeight: find.minHeight,
                      }}
                      onEndReached={loadMore}
                      onEndReachedThreshold={0.5}
                      onStartReached={newer && !searching ? loadNewer : undefined}
                      onStartReachedThreshold={0.5}
                      ListFooterComponent={
                        <View style={{ paddingVertical: CELL * 2 }}>
                          <MotionSlot swapKey={error ? "error" : "loading"}>
                            {error ? (
                              <>
                                <Text variant="body" tone="secondary">
                                  {strings.listeningHistory.failed}
                                </Text>
                                <TextButton
                                  label={strings.listeningHistory.tryAgain}
                                  onPress={refresh}
                                />
                              </>
                            ) : loading && !noMatches ? (
                              <ActivityIndicator />
                            ) : null}
                          </MotionSlot>
                        </View>
                      }
                    />
                  </>
                )}
              </Crossfade>
            </FindFrame>
          </SettingsEditorScreen>
        </Animated.View>
      </View>
      {selecting && <SelectionChrome backdropId={BACKDROP.settings} />}
    </View>
  );
}
