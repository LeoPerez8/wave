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
import { useState } from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useLocalisation } from "@/localisation/localisation";
import { usePeriodOf, useTopAlbums, useTopArtists, useTopSongs } from "@/stats/hooks";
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

function NothingPlayedHere({ period }: { period: StatsPeriod }) {
  return (
    <View style={{ paddingHorizontal: grid.margin }}>
      <NothingPlayed period={period} />
    </View>
  );
}

// Each is drawn from memory: `statsOpeningQueries`, or Stats' top for the period chosen there. A
// period chosen here keeps the last one's ranking until its own is read; a ranking chosen here for
// the first time shows the tabs alone until then.

function AllTopSongs({ period }: { period: StatsPeriod }) {
  const ranking = useTopSongs(period, STATS_SEE_ALL);
  const shown = usePeriodOf(ranking, period);
  useScreenContent(ranking !== undefined);
  if (ranking?.length === 0) return <NothingPlayedHere period={shown} />;
  return <RankedSongList ranking={ranking ?? []} context={statsSongsContext(shown)} />;
}

function AllTopAlbums({ period }: { period: StatsPeriod }) {
  const ranking = useTopAlbums(period, STATS_SEE_ALL);
  const shown = usePeriodOf(ranking, period);
  useScreenContent(ranking !== undefined);
  if (ranking?.length === 0) return <NothingPlayedHere period={shown} />;
  return <RankedAlbumList ranking={ranking ?? []} />;
}

function AllTopArtists({ period }: { period: StatsPeriod }) {
  const ranking = useTopArtists(period, STATS_SEE_ALL);
  const shown = usePeriodOf(ranking, period);
  useScreenContent(ranking !== undefined);
  if (ranking?.length === 0) return <NothingPlayedHere period={shown} />;
  return <RankedArtistList ranking={ranking ?? []} />;
}

/** The ranking chosen by the toggles, opened on what was chosen on Stats or Home. */
function Rankings({ opened }: { opened: StatsSeeAll }) {
  const [period, setPeriod] = useState<StatsPeriod>(opened.period);
  const [ranking, setRanking] = useState<StatsRanking>(opened.ranking);
  return (
    <>
      {/* Over the lists, not in them: each ranking is a list of its own, and the tab just chosen
          keeps a screen reader's focus only while it stays mounted. */}
      <View style={{ paddingHorizontal: grid.margin, paddingBottom: CELL * 2, gap: CELL }}>
        <PeriodTabs period={period} onChange={setPeriod} />
        <RankingTabs ranking={ranking} onChange={setRanking} />
      </View>
      {ranking === "songs" && <AllTopSongs period={period} />}
      {ranking === "albums" && <AllTopAlbums period={period} />}
      {ranking === "artists" && <AllTopArtists period={period} />}
    </>
  );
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
