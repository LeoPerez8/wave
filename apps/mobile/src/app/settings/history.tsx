import { useListScroll } from "@/lib/useListScroll";
import { useLocalisation } from "@/localisation/localisation";
import {
  ICON,
  UNKNOWN_SONG_TITLE,
  catalogueOf,
  formatTime,
  hasFindQuery,
  listeningHistoryDays,
  listeningHistoryRowState,
  snapshotSongVideoId,
  withOpacity,
  type AppLanguage,
  type ListeningHistoryRowState,
} from "@wave/core";
import type { LegendListRef } from "@legendapp/list/react-native";
import IconClockPin from "@tabler/icons-react-native/IconClockPin";
import { router, useLocalSearchParams } from "expo-router";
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
import { ActivityIndicator, Keyboard, View } from "react-native";
import { Text } from "@/components/Text";

import IconChevronDown from "@tabler/icons-react-native/IconChevronDown";
import { openMonths } from "@/library/round4";
import { Press } from "@/motion/Press";
import { CatalogLine } from "@/catalog/CatalogLine";
import { grid, CELL } from "@/catalog/grid";
import { BACKDROP, useChromeInset } from "@/chrome/chrome";
import { IconButton } from "@/components/IconButton";
import { TextButton } from "@/components/TextButton";
import type { ListeningHistoryRow } from "@wave/client/db/listeningHistory";
import { FindFrame, FindHead, useFindInLegendList } from "@/library/FindInPlaylist";
import { historyArtwork } from "@/library/historyArtwork";
import { useListeningHistory } from "@/library/useListeningHistory";
import { useSightedStore } from "@/lib/screenSight";
import { useScreenContent } from "@/lib/screenTiming";
import { openTrackActions } from "@/playback/ActionsMenu";
import { unavailableStreamedVideos } from "@/playback/PlayHistory";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { openYtSongActions } from "@/ytmusic/YtSongActions";
import { playYtSongs, playSongs } from "@/playback/actions";
import { playRankedSongs } from "@/playback/snapshotSongs";
import { historyCheckable, historyTarget } from "@/settings/historySelection";
import { SECTION_GAP, SettingsEditorScreen } from "@/settings/SettingsPage";
import { SelectionChrome } from "@/selection/SelectionChrome";
import { useListSelection } from "@/selection/useListSelection";
import { SongList } from "@/songs/SongList";
import type { SongRowActions } from "@/songs/SongRow";
import type { SongListEntry } from "@/songs/songListSources";
import { useThemeColor } from "@/theme/useThemeColor";

// The database filters history; this empty list reuses Find's field placement and scroll restoration.
const NO_LOCAL_ROWS: readonly never[] = [];
const noLocalText = () => null;

import { SwipedPlay, swipedPlay, useStored } from "@/library/round5";
const HISTORY_CONTEXT = { kind: "history", id: null } as const;
/** How long the play Go to this moment opens at stays tinted. */
const MOMENT_TINT_MS = 3000;

type Row =
  | { readonly kind: "day"; readonly key: string; readonly title: string }
  | { readonly kind: "play"; readonly key: string; readonly play: ListeningHistoryRow };

const rowKey = (row: Row): string => row.key;
type PlayRow = Extract<Row, { kind: "play" }>;
const isPlay = (row: Row): row is PlayRow => row.kind === "play";
/** A day heading, or a play whose song is gone with no stream, can't be checked. */
const checkable = (row: Row): boolean => isPlay(row) && historyCheckable(row.play);
const historyRowsTarget = (selected: readonly Row[]) =>
  historyTarget(selected.filter(isPlay).map((row) => row.play));
const slotType = (row: Row): string => row.kind;
/** Day headings size themselves. */
const slotSize = (): undefined => undefined;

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
 * search for it does nothing.
 */
const historyEntry = (
  play: ListeningHistoryRow,
  state: ListeningHistoryRowState,
  language: AppLanguage,
): SongListEntry => {
  const { snapshot, song } = play;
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
      disabled: state.disabled,
    },
    state: {
      playing: false,
      starred: false,
      remoteArtwork: true,
      trailingLabel: formatTime(language, play.startedAt),
    },
    // A missing song shows its download as it goes.
    facts: song === null ? undefined : { missing: song.path === null },
  };
};

/**
 * Counted plays, including streamed songs and saved rows for songs that have
 * since left. Opened with `at` (a search result's Go to this moment), the
 * full history centred on that play, above the search it came from.
 */
export default function ListeningHistoryScreen() {
  const { language, strings } = useLocalisation();
  const { at } = useLocalSearchParams<{ at?: string }>();
  const around = at === undefined || !/^\d+$/.test(at) ? undefined : Number(at);
  const list = useRef<LegendListRef>(null);
  const find = useFindInLegendList(list, NO_LOCAL_ROWS, noLocalText, true);
  const { listProps } = useListScroll(find.initialOffset);
  const searching = hasFindQuery(find.query);
  const {
    rows: plays,
    newer,
    loading,
    error,
    loadMore,
    loadNewer,
    refresh,
  } = useListeningHistory(find.query, around);
  useScreenContent(!loading || plays.length > 0);
  const bottom = useChromeInset();
  const accent = useThemeColor("accent");
  const secondaryInk = useThemeColor("secondary");
  // Followed once for the list: whether each removed song's stream can still play.
  const ytMusic = useYtMusicEnabled();
  const refused = useSightedStore(
    unavailableStreamedVideos.subscribe,
    unavailableStreamedVideos.get,
  );
  const stateOf = (play: ListeningHistoryRow) =>
    listeningHistoryRowState(searchedPlay(play), ytMusic, refused, true);
  const rows = useMemo(
    () =>
      listeningHistoryDays(plays, undefined, language).flatMap<Row>((day) => [
        { kind: "day", key: `day:${day.key}`, title: day.title },
        ...day.plays.map((play): Row => ({ kind: "play", key: `play:${play.id}`, play })),
      ]),
    [plays, language],
  );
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
  // The moment's row: where the list opens, tinted for a few seconds.
  const momentIndex =
    around === undefined || searching
      ? -1
      : rows.findIndex((row) => row.kind === "play" && row.play.id === around);
  const opening = around !== undefined && loading && plays.length === 0;
  const [tinted, setTinted] = useState(around);
  useEffect(() => {
    if (tinted === undefined || opening) return;
    const timer = setTimeout(() => setTinted(undefined), MOMENT_TINT_MS);
    return () => clearTimeout(timer);
  }, [tinted, opening]);
  // One button per play and label, kept so its row isn't drawn again.
  const goToMoment = strings.listeningHistory.goToMoment;
  const [momentButtons] = useState(() => new Map<string, ReactNode>());
  const swiped = useStored(swipedPlay);
  const firstPlay = plays[2]?.id;
  const decorateRow = useCallback(
    (row: ReactElement, item: Row): ReactNode => {
      if (item.kind !== "play") return row;
      const { id } = item.play;
      if (swiped && id === firstPlay) return <SwipedPlay>{row}</SwipedPlay>;
      if (searching && !selecting) {
        const kept = `${goToMoment}:${id}`;
        let button = momentButtons.get(kept);
        if (button === undefined) {
          button = (
            <IconButton
              icon={IconClockPin}
              iconSize={ICON.settings.size}
              strokeWidth={ICON.settings.stroke}
              size={grid.upNextCell}
              tone="secondary"
              label={goToMoment}
              onPress={() => {
                Keyboard.dismiss();
                router.push({ pathname: "/settings/history", params: { at: String(id) } });
              }}
            />
          );
          momentButtons.set(kept, button);
        }
        return cloneElement(row as ReactElement<SongRowActions>, { accessory: button });
      }
      return id === tinted && !opening ? (
        <View
          style={{
            backgroundColor: withOpacity(accent, 0.16),
            marginHorizontal: -grid.margin,
            paddingHorizontal: grid.margin,
          }}
        >
          {row}
        </View>
      ) : (
        row
      );
    },
    [searching, selecting, momentButtons, goToMoment, tinted, opening, accent, swiped, firstPlay],
  );

  return (
    <View className="flex-1 bg-background">
      <View nativeID={BACKDROP.settings} collapsable={false} className="flex-1">
        <SettingsEditorScreen page="history">
          <FindFrame find={find} of="history">
            {opening ? (
              <ActivityIndicator style={{ paddingVertical: CELL * 2 }} />
            ) : (
              <SongList
                {...listProps}
                ref={list}
                initialScrollOffset={find.initialScrollOffset}
                initialScrollIndex={
                  momentIndex === -1 ? undefined : { index: momentIndex, viewPosition: 0.5 }
                }
                maintainVisibleContentPosition={
                  around !== undefined && !searching ? { data: true } : undefined
                }
                ListHeaderComponent={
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
                }
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                className="flex-1"
                data={rows}
                keyExtractor={rowKey}
                song={(row) =>
                  row.kind === "play" ? historyEntry(row.play, stateOf(row.play), language) : null
                }
                context={HISTORY_CONTEXT}
                selection={selection}
                renderSlot={({ item, index }) =>
                  // A day's label sits 8dp over its plays, 40dp under the day before (the first under the find field).
                  item.kind === "day" ? (
                    <View
                      style={{
                        paddingTop: index === 0 ? CELL * 3 : SECTION_GAP,
                        paddingBottom: CELL,
                      }}
                    >
                      <Press
                        accessibilityLabel={item.title}
                        accessibilityRole="button"
                        onPress={openMonths}
                      >
                        <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
                          <CatalogLine header>{item.title}</CatalogLine>
                          <IconChevronDown size={16} color={secondaryInk} strokeWidth={2} />
                        </View>
                      </Press>
                    </View>
                  ) : null
                }
                slotType={slotType}
                slotSize={slotSize}
                decorateRow={decorateRow}
                extraData={`${tinted}:${swiped}`}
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
                ListEmptyComponent={
                  !loading && !error ? (
                    <Text variant="body" tone="secondary" style={{ paddingTop: CELL * 3 }}>
                      {hasFindQuery(find.query)
                        ? strings.library.noMatch.history
                        : strings.listeningHistory.empty}
                    </Text>
                  ) : null
                }
                ListFooterComponent={
                  <View style={{ paddingVertical: CELL * 2 }}>
                    {loading && <ActivityIndicator />}
                    {error && (
                      <>
                        <Text variant="body" tone="secondary">
                          {strings.listeningHistory.failed}
                        </Text>
                        <TextButton label={strings.listeningHistory.tryAgain} onPress={refresh} />
                      </>
                    )}
                  </View>
                }
              />
            )}
          </FindFrame>
        </SettingsEditorScreen>
      </View>
      {selecting && <SelectionChrome backdropId={BACKDROP.settings} />}
    </View>
  );
}
