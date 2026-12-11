import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useListScroll } from "@/lib/useListScroll";
import { useLocalisation } from "@/localisation/localisation";
import { usePositions } from "@/lib/usePositions";
import { heldAnimatedListScroll } from "@/motion/HeldScrollLock";
import type { PlayedAlbum, PlayedArtist } from "@wave/client/db/playedEntities";
import { PlayedAlbumRow, PlayedArtistRow, type PlayedRowSelection } from "./PlayedEntityViews";
import IconChartBar from "@tabler/icons-react-native/IconChartBar";

import {
  statsPeriods,
  discoverTrackId,
  RADIUS,
  recapId,
  recapTileLines,
  recapTitle,
  type Catalogue,
  type QueueContext,
  type RecapPeriod,
  type RowMenuAction,
  type StatsPeriod,
} from "@wave/core";
import { useCallback, useMemo, type ReactElement } from "react";
import { ScrollView, Text, useWindowDimensions, View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { useChromeInset } from "@/chrome/chrome";
import { EmptyState } from "@/components/EmptyState";
import { SegmentedControl } from "@/components/SegmentedControl";
import { openRecap } from "@/library/routes";
import { Press } from "@/motion/Press";
import { openOnlineAlbumActions } from "./onlineAlbumActions";
import { playPlaylist } from "@/playback/actions";
import { openAlbumActions, openArtistActions, type MenuOptions } from "@/playback/ActionsMenu";
import { useListSelection, type ListSelection } from "@/selection/useListSelection";
import { mixedSongEntry, openMixedSongActions, runMixedSongSwipe } from "@/songs/mixedSongs";
import { SongList, SongPreview } from "@/songs/SongList";

import type { Ranked, StatsSong } from "./Stats";
import { recapCardHeight } from "./recapAnnouncement";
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

/**
 * A ranked song: numbered by rank (the top one in ember), its counted plays in
 * the length's cell. A streamed song is a plain streamed row, dimmed with its
 * tap doing nothing while it can't play.
 */
const rankedSongEntry = (entry: Ranked<StatsSong>, rank: number, strings: Catalogue) =>
  mixedSongEntry(
    entry.item,
    {
      leading: { kind: "rank", number: rank },
      trailingLabel: strings.stats.plays(entry.countedPlays),
    },
    true,
  );

/** A song ranking's key: the song's queue id. */
const rankedSongKey = (entry: Ranked<StatsSong>): string => discoverTrackId(entry.item);

/**
 * A ranking's rows, rank and play order, for a preview or its See all. Its
 * songs' menus offer Select, which checks songs in this ranking only.
 */
const useRankedSongRows = (ranking: readonly Ranked<StatsSong>[], context: QueueContext) => {
  const songs = useMemo(() => ranking.map((entry) => entry.item), [ranking]);
  const selection = useListSelection({
    items: ranking,
    keyOf: rankedSongKey,
    target: rankedSongsTarget,
  });
  const { strings } = useLocalisation();
  const places = usePositions(ranking);
  const song = useCallback(
    (entry: Ranked<StatsSong>) => rankedSongEntry(entry, (places.get(entry) ?? 0) + 1, strings),
    [places, strings],
  );
  return {
    data: ranking,
    keyExtractor: rankedSongKey,
    song,
    context,
    onPlay: (entry: Ranked<StatsSong>) => void playPlaylist(songs, places.get(entry), context),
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
  context,
}: {
  ranking: readonly Ranked<StatsSong>[];
  /** What tapping a song plays: the ranking, from the song (see `statsSongsContext`). */
  context: QueueContext;
}) {
  return <SongPreview {...useRankedSongRows(ranking, context)} />;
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
        <View key={entry.item.id}>
          <RankedAlbumRow entry={entry} index={index} selection={selection} />
        </View>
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
        <View key={entry.item.id}>
          <RankedArtistRow entry={entry} index={index} selection={selection} />
        </View>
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
  const { listProps } = useListScroll(0);
  const renderItem = useCallback(
    ({ item, index }: { item: Ranked<A>; index: number }) => renderRow(item, index),
    [renderRow],
  );
  return (
    <AnimatedLegendList
      refScrollView={listProps.refScrollView}
      scrollEventThrottle={16}
      renderScrollComponent={heldAnimatedListScroll}
      className="flex-1"
      data={ranking}
      keyExtractor={rankedKey}
      renderItem={renderItem}
      extraData={checkedKeys}
      estimatedItemSize={grid.row}
      getFixedItemSize={() => grid.row}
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
 * See all › Top songs: the Stats screen's rows, virtualised. Tap and
 * long-press behave as on the Stats screen.
 */
export function RankedSongList({
  ranking,
  period,
  header,
}: {
  ranking: readonly Ranked<StatsSong>[];
  period: StatsPeriod;
  header?: ReactElement;
}) {
  const bottomInset = useChromeInset();
  const { listProps } = useListScroll(0);
  const context = useMemo(() => statsSongsContext(period), [period]);
  return (
    <View className="flex-1">
      <SongList
        {...listProps}
        {...useRankedSongRows(ranking, context)}
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
        ListHeaderComponent={header}
      />
    </View>
  );
}

/** A Recap's tile on Stats' Recaps row. */
const RECAP_TILE = { width: CELL * 17, height: CELL * 21 } as const;

/**
 * A Recap's tile and Home's card stand a year's apart from the months' by
 * their label and "ready" line (the catalogue's `recap.kinds`, `recap.ready`)
 * and their colour: purple for a year, indigo for a month.
 */
const RECAP_COLOUR: { readonly [K in RecapPeriod["kind"]]: string } = {
  month: "bg-recap-indigo",
  year: "bg-recap-purple",
};

/**
 * Home's card for a new Recap (Core's `recapToAnnounce`), shown until it's
 * opened. Tapping it plays its stories.
 */
export function RecapCard({ period }: { period: RecapPeriod }) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const ready = strings.recap.ready[period.kind];
  const colour = RECAP_COLOUR[period.kind];
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={`${ready}: ${recapTitle(period, strings)}`}
      onPress={() => openRecap(period)}
      haptic="selection"
      className={colour}
      style={{
        borderRadius: RADIUS.recap,
        padding: CELL * 2,
        gap: CELL / 2,
        minHeight: recapCardHeight(fontScale),
      }}
    >
      <Text className="font-sans text-footnote font-semibold text-on-recap opacity-80">
        {ready}
      </Text>
      <Text numberOfLines={1} className="font-sans text-title2 font-bold text-on-recap">
        {recapTitle(period, strings)}
      </Text>
      <Text className="font-sans text-subheadline text-on-recap opacity-80">
        {strings.recap.tapToWatch}
      </Text>
    </Press>
  );
}

/**
 * Stats' Recaps row: a tile for every Recap, newest first (each year ahead
 * of its months), scrolling sideways to the screen's edges. Tapping one
 * plays its stories.
 */
export function RecapsRow({ recaps }: { recaps: readonly RecapPeriod[] }) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  // Keep full month names readable as system type grows, on the catalog's cell grid.
  const tileWidth = Math.ceil((RECAP_TILE.width * Math.max(1, fontScale)) / CELL) * CELL;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -grid.margin }}
      contentContainerStyle={{ paddingHorizontal: grid.margin, gap: CELL * 1.5 }}
    >
      {recaps.map((period) => (
        <Press
          key={recapId(period)}
          accessibilityRole="button"
          accessibilityLabel={strings.recap.tileLabel(period)}
          onPress={() => openRecap(period)}
          haptic="selection"
          className={`justify-end ${RECAP_COLOUR[period.kind]}`}
          style={{
            borderRadius: RADIUS.recap,
            width: tileWidth,
            minHeight: RECAP_TILE.height,
            padding: CELL * 1.5,
          }}
        >
          <Text className="font-sans text-footnote font-semibold text-on-recap opacity-80">
            {strings.recap.kinds[period.kind]}
          </Text>
          <Text className="font-sans text-title3 font-bold text-on-recap">
            {recapTileLines(period, strings).join("\n")}
          </Text>
        </Press>
      ))}
    </ScrollView>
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
