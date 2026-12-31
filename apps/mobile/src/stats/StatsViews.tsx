import { motionDuration, useReducedMotion } from "@/motion/motionDuration";
import type { StatsGenrePage } from "@wave/client/db/statsGenreQuery";
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  ReduceMotion,
  useSharedValue,
  type EntryAnimationsValues,
  type ExitAnimationsValues,
} from "react-native-reanimated";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { rowTransition } from "@/motion/rowTransition";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useLegendListRef } from "@/lib/legendListRef";
import { useListScroll } from "@/lib/useListScroll";
import { useLocalisation } from "@/localisation/localisation";
import { usePositions } from "@/lib/usePositions";
import { heldAnimatedListScroll } from "@/motion/HeldScrollLock";
import type { PlayedAlbum, PlayedArtist } from "@wave/client/db/playedEntities";
import { PlayedAlbumRow, PlayedArtistRow, type PlayedRowSelection } from "./PlayedEntityViews";
import IconChartBar from "@tabler/icons-react-native/IconChartBar";

import {
  MOTION_MS,
  statsPeriods,
  discoverTrackId,
  type QueueContext,
  type RowMenuAction,
  type StatsPeriod,
  type StatsRanking,
} from "@wave/core";
import { useCallback, useLayoutEffect, useRef, useMemo, type ReactElement } from "react";
import { useWindowDimensions, View } from "react-native";

import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import { EmptyState } from "@/components/EmptyState";
import { SegmentedControl } from "@/components/SegmentedControl";
import { openOnlineAlbumActions } from "./onlineAlbumActions";
import { isSnapshotSong, playRankedSongs } from "@/playback/snapshotSongs";
import { openAlbumActions, openArtistActions, type MenuOptions } from "@/playback/ActionsMenu";
import { useListSelection, type ListSelection } from "@/selection/useListSelection";
import { mixedSongEntry, openMixedSongActions, runMixedSongSwipe } from "@/songs/mixedSongs";
import { SongList, SongPreview } from "@/songs/SongList";

const RANK_LAYOUT = LinearTransition.duration(MOTION_MS.tabSwitch).reduceMotion(
  ReduceMotion.System,
);
const RANK_ENTER = FadeIn.duration(MOTION_MS.tabSwitch).reduceMotion(ReduceMotion.System);
const RANK_EXIT = FadeOut.duration(MOTION_MS.tabSwitch).reduceMotion(ReduceMotion.System);

import type { Ranked, StatsSong } from "./Stats";
import {
  rankedAlbumKey,
  rankedAlbumsTarget,
  rankedArtistKey,
  rankedArtistsTarget,
  rankedSongsTarget,
  selectableArtists,
  type RankedLibraryArtist,
} from "./rankingSelection";

/** What tapping a song in a period's song ranking plays: that ranking. */
export const statsSongsContext = (period: StatsPeriod): QueueContext => ({
  kind: "stats",
  id: `songs-${period}`,
});

/** What a genre's page plays: its songs over that period. */
export const statsGenreContext = (family: string, period: StatsPeriod): QueueContext => ({
  kind: "stats",
  id: `genre-${family}-${period}`,
});

/**
 * The period selector: the one segmented control spanning the row, a tab per
 * period, each named in full for TalkBack ("Last 7 days" for "7 days").
 */
export function PeriodTabs({
  period,
  onChange,
}: {
  period: StatsPeriod;
  onChange: (period: StatsPeriod) => void;
}) {
  const { strings } = useLocalisation();
  return (
    // The control lays out at its drawn track's height; its targets reach a cell past it.
    <View style={{ paddingVertical: CELL }}>
      <SegmentedControl
        role="tab"
        fill
        label={strings.stats.periodTabs}
        selected={period}
        onSelect={onChange}
        segments={statsPeriods(strings).map((option) => ({
          id: option.id,
          label: option.tab,
          accessibilityLabel: option.label,
        }))}
      />
    </View>
  );
}

/** Most played's three rankings, in the order of their toggles. */
const RANKINGS = ["songs", "artists", "albums"] as const satisfies readonly StatsRanking[];

/** The toggles over Most played: Songs, Artists and Albums. */
export function RankingTabs({
  ranking,
  onChange,
}: {
  ranking: StatsRanking;
  onChange: (ranking: StatsRanking) => void;
}) {
  const { strings } = useLocalisation();
  return (
    <SegmentedControl
      role="tab"
      fill
      label={strings.stats.rankingTabs}
      selected={ranking}
      onSelect={onChange}
      segments={RANKINGS.map((id) => ({ id, label: strings.stats.facts[id] }))}
    />
  );
}

/**
 * A ranked song: rank beside the cover (the top one in ember), its counted plays in
 * the length's cell, compact ("5×") and spoken in full. A streamed song is a plain
 * streamed row, dimmed with its tap doing nothing while it can't play.
 */
const rankedSongEntry = (entry: Ranked<StatsSong>, rank: number | undefined) =>
  mixedSongEntry(
    entry.item,
    { leading: { kind: "rankedCover", number: rank }, countedPlays: entry.countedPlays },
    true,
  );

/** A song ranking's key: the song's queue id. */
const rankedSongKey = (entry: Ranked<StatsSong>): string => discoverTrackId(entry.item);

/** A song known only from its plays has no check until a tap finds its video. */
const rankedSongCheckable = (entry: Ranked<StatsSong>): boolean => !isSnapshotSong(entry.item);

/**
 * A ranking's rows, rank and play order, for a preview or its See all. Its
 * songs' menus offer Select, which checks songs in this ranking only. A tap
 * queues [queued], which starts with the ranking's songs.
 */
export const useRankedSongRows = (
  ranking: readonly Ranked<StatsSong>[],
  context: QueueContext,
  numbered = true,
  queued = ranking,
  fixedRankLabels = false,
) => {
  const songs = useMemo(() => queued.map((entry) => entry.item), [queued]);
  const listed = useListSelection({
    items: ranking,
    keyOf: rankedSongKey,
    target: rankedSongsTarget,
  });
  const selection = useMemo(() => ({ ...listed, checkable: rankedSongCheckable }), [listed]);
  const places = usePositions(ranking);
  const song = useCallback(
    (entry: Ranked<StatsSong>) =>
      numbered
        ? rankedSongEntry(entry, fixedRankLabels ? undefined : (places.get(entry) ?? 0) + 1)
        : mixedSongEntry(entry.item, undefined, true),
    [places, numbered, fixedRankLabels],
  );
  return {
    data: ranking,
    keyExtractor: rankedSongKey,
    song,
    context,
    onPlay: (entry: Ranked<StatsSong>) => void playRankedSongs(songs, places.get(entry), context),
    onMenu: (entry: Ranked<StatsSong>, options: MenuOptions) =>
      openMixedSongActions(entry.item, options),
    selection,
    onSongSwipe: (entry: Ranked<StatsSong>, shown: RowMenuAction) =>
      runMixedSongSwipe(entry.item, shown),
  };
};

/**
 * A song ranking: each row numbered by rank (the top one in ember), with its
 * counted plays where other lists show the length. Tapping a song plays the ranking from it;
 * long-press opens the song's menu.
 */
export function RankedSongs({
  ranking,
  queued,
  immediate,
  animateChanges = false,
  context,
}: {
  ranking: readonly Ranked<StatsSong>[];
  /** The longer ranking a tap queues, when [ranking] is only its top. */
  queued?: readonly Ranked<StatsSong>[];
  immediate?: boolean;
  /** Move matching entries between visible ranks as the period changes. */
  animateChanges?: boolean;
  /** What tapping a song plays: the ranking, from the song (see `statsSongsContext`). */
  context: QueueContext;
}) {
  return (
    <SongPreview
      immediate={immediate}
      animateChanges={animateChanges}
      fixedRankLabels={animateChanges}
      {...useRankedSongRows(ranking, context, true, queued, animateChanges)}
    />
  );
}

type AlbumSelection = ListSelection<Ranked<PlayedAlbum>>;
type ArtistSelection = ListSelection<RankedLibraryArtist>;

/** An album ranking's own selection: the albums' bar, or the mixed one with a streamed album. */
const useRankedAlbumSelection = (ranking: readonly Ranked<PlayedAlbum>[]): AlbumSelection =>
  useListSelection({ items: ranking, keyOf: rankedAlbumKey, target: rankedAlbumsTarget });

/** An artist ranking's own selection, over its Library artists, with the artists' bar. */
const useRankedArtistSelection = (ranking: readonly Ranked<PlayedArtist>[]): ArtistSelection => {
  const items = useMemo(() => selectableArtists(ranking), [ranking]);
  return useListSelection({ items, keyOf: rankedArtistKey, target: rankedArtistsTarget });
};

/**
 * A ranked album: rank, cover, title over the album artist and its counted
 * plays. Its menu offers Select; an album played only from YT Music, which
 * has no menu of its own, gets one with only Select.
 */
function RankedAlbumRow({
  entry,
  index,
  selection,
}: {
  entry: Ranked<PlayedAlbum>;
  index: number;
  selection: AlbumSelection;
}) {
  const { strings } = useLocalisation();
  const album = entry.item;
  const select = () => selection.start(entry);
  const rowSelection: PlayedRowSelection = {
    selecting: selection.selecting,
    checked: selection.selecting ? selection.isChecked(entry) : undefined,
    onPress: () => selection.toggle(entry),
    onLongPress:
      "online" in album
        ? () => openOnlineAlbumActions(album, { onSelect: select })
        : () => openAlbumActions(album, { onSelect: select }),
  };
  return (
    <PlayedAlbumRow
      album={album}
      detail={strings.stats.plays(entry.countedPlays)}
      index={index}
      selection={rowSelection}
    />
  );
}

/**
 * A ranked artist, including a streamed artist absent from the Library. A
 * Library artist's menu offers Select; a streamed one has no menu and is
 * dimmed while its ranking selects.
 */
function RankedArtistRow({
  entry,
  index,
  selection,
}: {
  entry: Ranked<PlayedArtist>;
  index: number;
  selection: ArtistSelection;
}) {
  const { strings } = useLocalisation();
  const artist = entry.item;
  let rowSelection: PlayedRowSelection = { selecting: selection.selecting };
  if (!("online" in artist)) {
    const library: RankedLibraryArtist = { ...entry, item: artist };
    rowSelection = {
      selecting: selection.selecting,
      checked: selection.selecting ? selection.isChecked(library) : undefined,
      onPress: () => selection.toggle(library),
      onLongPress: () => openArtistActions(artist, { onSelect: () => selection.start(library) }),
    };
  }
  return (
    <PlayedArtistRow
      artist={artist}
      detail={strings.stats.plays(entry.countedPlays)}
      index={index}
      selection={rowSelection}
    />
  );
}

/**
 * An album ranking. Tapping an album opens it; long-press opens the album's
 * menu, whose Select checks albums in this ranking.
 */
export function RankedAlbums({ ranking }: { ranking: readonly Ranked<PlayedAlbum>[] }) {
  const selection = useRankedAlbumSelection(ranking);
  return (
    <View>
      {ranking.map((entry, index) => (
        <Animated.View
          key={entry.item.id}
          layout={RANK_LAYOUT}
          entering={RANK_ENTER}
          exiting={RANK_EXIT}
        >
          <RankedAlbumRow entry={entry} index={index} selection={selection} />
        </Animated.View>
      ))}
    </View>
  );
}

/**
 * An artist ranking, credited by track artist. Tapping an artist opens it;
 * long-press opens the artist's menu, whose Select checks artists in this ranking.
 */
export function RankedArtists({ ranking }: { ranking: readonly Ranked<PlayedArtist>[] }) {
  const selection = useRankedArtistSelection(ranking);
  return (
    <View>
      {ranking.map((entry, index) => (
        <Animated.View
          key={entry.item.id}
          layout={RANK_LAYOUT}
          entering={RANK_ENTER}
          exiting={RANK_EXIT}
        >
          <RankedArtistRow entry={entry} index={index} selection={selection} />
        </Animated.View>
      ))}
    </View>
  );
}

/** A See all list of albums or artists, virtualised like `RankedSongList`. */
function RankedEntityList<A extends { readonly id: number | string }>({
  ranking,
  renderRow,
  checkedKeys,
  header,
}: {
  ranking: readonly Ranked<A>[];
  renderRow: (entry: Ranked<A>, index: number) => ReactElement;
  /** The checked keys while selecting, so rows redraw as they change. */
  checkedKeys: unknown;
  header?: ReactElement | undefined;
}) {
  const bottomInset = useChromeInset();
  const rowHeight = twoLineRowHeight(useWindowDimensions().fontScale);
  const { legendProps } = useListScroll(0);
  const list = useLegendListRef();
  const renderItem = useCallback(
    ({ item, index }: { item: Ranked<A>; index: number }) => (
      <Animated.View layout={RANK_LAYOUT} entering={RANK_ENTER} exiting={RANK_EXIT}>
        {renderRow(item, index)}
      </Animated.View>
    ),
    [renderRow],
  );
  return (
    <AnimatedLegendList
      ref={list}
      {...legendProps}
      renderScrollComponent={heldAnimatedListScroll}
      className="flex-1"
      data={ranking}
      keyExtractor={rankedKey}
      renderItem={renderItem}
      itemLayoutAnimation={rowTransition}
      extraData={checkedKeys}
      estimatedItemSize={rowHeight}
      getFixedItemSize={() => rowHeight}
      recycleItems
      contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      ListHeaderComponent={header}
    />
  );
}

/** See all › Top albums: the Stats screen's rows, virtualised. */
export function RankedAlbumList({
  ranking,
  header,
}: {
  ranking: readonly Ranked<PlayedAlbum>[];
  header?: ReactElement;
}) {
  const selection = useRankedAlbumSelection(ranking);
  const renderRow = useCallback(
    (entry: Ranked<PlayedAlbum>, index: number) => (
      <RankedAlbumRow entry={entry} index={index} selection={selection} />
    ),
    [selection],
  );
  return (
    <RankedEntityList
      ranking={ranking}
      renderRow={renderRow}
      checkedKeys={selection.selection}
      header={header}
    />
  );
}

/** See all › Top artists: the Stats screen's rows, virtualised. */
export function RankedArtistList({
  ranking,
  header,
}: {
  ranking: readonly Ranked<PlayedArtist>[];
  header?: ReactElement;
}) {
  const selection = useRankedArtistSelection(ranking);
  const renderRow = useCallback(
    (entry: Ranked<PlayedArtist>, index: number) => (
      <RankedArtistRow entry={entry} index={index} selection={selection} />
    ),
    [selection],
  );
  return (
    <RankedEntityList
      ranking={ranking}
      renderRow={renderRow}
      checkedKeys={selection.selection}
      header={header}
    />
  );
}

/** A See all list's key: the ranked entity's id. */
const rankedKey = (entry: Ranked<{ readonly id: number | string }>): string =>
  String(entry.item.id);

/**
 * See all › Top songs, and a genre's songs: the Stats screen's rows, virtualised. Tap and
 * long-press behave as on the Stats screen.
 */
export function RankedSongList({
  ranking,
  context,
  header,
  numbered,
}: {
  ranking: readonly Ranked<StatsSong>[];
  context: QueueContext;
  header?: ReactElement;
  /** Unless false, each row shows its rank and plays; else its length. */
  numbered?: boolean;
}) {
  const bottomInset = useChromeInset();
  const { listProps } = useListScroll(0);
  return (
    <View className="flex-1">
      <SongList
        {...listProps}
        {...useRankedSongRows(ranking, context, numbered)}
        animated
        itemLayoutAnimation={rowTransition}
        itemEntering={RANK_ENTER}
        itemExiting={RANK_EXIT}
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
        ListHeaderComponent={header}
      />
    </View>
  );
}

/** A ranking's empty state: nothing was played enough to count in `period`. */
export function NothingPlayed({ period }: { period: StatsPeriod }) {
  const { strings } = useLocalisation();
  return (
    <EmptyState
      icon={IconChartBar}
      // "No plays in the last 7 days", or "No plays yet" for all time.
      title={strings.stats.noPlays[period]}
      // Core's counted-play rule (`isCountedPlay`).
      message={strings.stats.countedHint}
    />
  );
}

/** Both rankings share one scroll view so the tab under the finger never unmounts.
 * Artists use non-song slots, with their own menus, keys and selection. */
export function GenreRanking({
  tab,
  page,
  context,
  header,
}: {
  tab: "songs" | "artists";
  page: StatsGenrePage | undefined;
  context: QueueContext;
  header: ReactElement;
}) {
  const songs = useRankedSongRows(page?.songs ?? [], context);
  const artists = useRankedArtistSelection(page?.artists ?? []);
  const { listProps } = useListScroll(0);
  const bottom = useChromeInset();
  const reduced = useReducedMotion();
  const until = useSharedValue(0);
  const previous = useRef(tab);
  const endSongs = songs.selection.end;
  const endArtists = artists.end;
  useLayoutEffect(() => {
    if (previous.current !== tab) {
      previous.current = tab;
      if (tab === "artists") endSongs();
      else endArtists();
      until.set(reduced ? 0 : Date.now() + motionDuration(MOTION_MS.tabSwitch));
    }
  }, [tab, endSongs, endArtists, until, reduced]);
  // Parked cells and later recycling never replay a tab switch.
  const decorate = useCallback(
    (child: ReactElement) => {
      if (reduced) return child;
      const enter = (frame: EntryAnimationsValues) => {
        "worklet";
        return Date.now() < until.get()
          ? enterContent(frame)
          : { initialValues: {}, animations: {} };
      };
      const leave = (frame: ExitAnimationsValues) => {
        "worklet";
        return Date.now() < until.get()
          ? leaveContent(frame)
          : { initialValues: {}, animations: {} };
      };
      return (
        <Animated.View key={tab} entering={enter} exiting={leave}>
          {child}
        </Animated.View>
      );
    },
    [tab, reduced, until],
  );
  const common = {
    ...listProps,
    className: "flex-1",
    contentContainerStyle: { paddingHorizontal: grid.margin, paddingBottom: bottom },
    ListHeaderComponent: header,
  };
  return tab === "songs" ? (
    <SongList {...common} {...songs} decorateRow={decorate} />
  ) : (
    <SongList
      {...common}
      data={page?.artists ?? []}
      keyExtractor={(entry) => "artist:" + entry.item.id}
      context={context}
      song={() => null}
      onPlay={() => {}}
      onMenu={() => {}}
      extraData={artists.selection}
      renderSlot={({ item, index }) =>
        decorate(<RankedArtistRow entry={item} index={index} selection={artists} />)
      }
    />
  );
}
