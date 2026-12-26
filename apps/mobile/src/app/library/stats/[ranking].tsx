import { useScreenContent } from "@/lib/screenTiming";
import IconChartBar from "@tabler/icons-react-native/IconChartBar";
import {
  STATS_SEE_ALL,
  statsSeeAll,
  type StatsPeriod,
  type StatsRanking,
  type StatsSeeAll,
} from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useState, type ReactElement } from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useLocalisation } from "@/localisation/localisation";
import { useTopAlbums, useTopArtists, useTopSongs } from "@/stats/hooks";
import {
  NothingPlayed,
  PeriodTabs,
  RankedAlbumList,
  RankedArtistList,
  RankedSongList,
  RankingTabs,
  statsSongsContext,
} from "@/stats/StatsViews";
import { PageTopGradient } from "@/pageGradient/PageGradient";

/** One ranking over a period, under the page's tabs. */
interface AllTopProps {
  readonly period: StatsPeriod;
  readonly header: ReactElement;
}

function NothingPlayedHere({ period, header }: AllTopProps) {
  return (
    <View style={{ paddingHorizontal: grid.margin }}>
      {header}
      <NothingPlayed period={period} />
    </View>
  );
}

// Each is drawn from memory: `statsOpeningQueries`, or Stats' top for the period chosen there. A
// period or a ranking chosen here first shows the tabs alone.

function AllTopSongs({ period, header }: AllTopProps) {
  const ranking = useTopSongs(period, STATS_SEE_ALL);
  useScreenContent(ranking !== undefined);
  if (ranking?.length === 0) return <NothingPlayedHere period={period} header={header} />;
  return (
    <RankedSongList ranking={ranking ?? []} context={statsSongsContext(period)} header={header} />
  );
}

function AllTopAlbums({ period, header }: AllTopProps) {
  const ranking = useTopAlbums(period, STATS_SEE_ALL);
  useScreenContent(ranking !== undefined);
  if (ranking?.length === 0) return <NothingPlayedHere period={period} header={header} />;
  return <RankedAlbumList ranking={ranking ?? []} header={header} />;
}

function AllTopArtists({ period, header }: AllTopProps) {
  const ranking = useTopArtists(period, STATS_SEE_ALL);
  useScreenContent(ranking !== undefined);
  if (ranking?.length === 0) return <NothingPlayedHere period={period} header={header} />;
  return <RankedArtistList ranking={ranking ?? []} header={header} />;
}

/** The ranking chosen by the toggles, opened on what was chosen on Stats or Home. */
function Rankings({ opened }: { opened: StatsSeeAll }) {
  const [period, setPeriod] = useState<StatsPeriod>(opened.period);
  const [ranking, setRanking] = useState<StatsRanking>(opened.ranking);
  const header = (
    <View style={{ paddingBottom: CELL * 2, gap: CELL }}>
      <PeriodTabs period={period} onChange={setPeriod} />
      <RankingTabs ranking={ranking} onChange={setRanking} />
    </View>
  );
  switch (ranking) {
    case "songs":
      return <AllTopSongs period={period} header={header} />;
    case "albums":
      return <AllTopAlbums period={period} header={header} />;
    case "artists":
      return <AllTopArtists period={period} header={header} />;
  }
}

/** Stats › Most played: up to 100 songs, artists or albums over a period; "gone" for a ranking there isn't. */
export default function StatsSeeAllScreen() {
  const { strings } = useLocalisation();
  const params = useLocalSearchParams<{ ranking: string; period: string }>();
  const opened = statsSeeAll(params.ranking, params.period);
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader
        title={opened === undefined ? strings.home.sections.stats : strings.stats.mostPlayed}
      />
      {opened === undefined ? (
        <View style={{ paddingHorizontal: grid.margin }}>
          <EmptyState
            icon={IconChartBar}
            title={strings.stats.rankingGoneTitle}
            message={strings.stats.rankingGoneMessage}
          />
        </View>
      ) : (
        <Rankings opened={opened} />
      )}
    </View>
  );
}
