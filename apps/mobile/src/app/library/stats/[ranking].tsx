import { useScreenContent } from "@/lib/screenTiming";
import IconChartBar from "@tabler/icons-react-native/IconChartBar";
import { STATS_SEE_ALL, statsSeeAll, type StatsPeriod, type StatsSeeAll } from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useLocalisation } from "@/localisation/localisation";
import { useTopAlbums, useTopArtists, useTopSongs } from "@/stats/hooks";
import {
  NothingPlayed,
  RankedAlbumList,
  RankedArtistList,
  RankedSongList,
  statsSongsContext,
} from "@/stats/StatsViews";
import { PageTopGradient } from "@/pageGradient/PageGradient";

/** The list's opening: the period it covers. */
function PeriodLine({ period }: { period: StatsPeriod }) {
  const { strings } = useLocalisation();
  return (
    <View style={{ paddingBottom: CELL }}>
      <CatalogLine header>{strings.stats.periods[period].label}</CatalogLine>
    </View>
  );
}

function NothingPlayedHere({ period }: { period: StatsPeriod }) {
  return (
    <View style={{ paddingHorizontal: grid.margin }}>
      <NothingPlayed period={period} />
    </View>
  );
}

function AllTopSongs({ period }: { period: StatsPeriod }) {
  const ranking = useTopSongs(period, STATS_SEE_ALL);
  useScreenContent(ranking !== undefined);
  // Drawn from memory (`statsOpeningQueries`, or Stats' top for the period chosen there).
  if (ranking === undefined) return null;
  if (ranking.length === 0) return <NothingPlayedHere period={period} />;
  return (
    <RankedSongList
      ranking={ranking}
      context={statsSongsContext(period)}
      header={<PeriodLine period={period} />}
    />
  );
}

function AllTopAlbums({ period }: { period: StatsPeriod }) {
  const ranking = useTopAlbums(period, STATS_SEE_ALL);
  useScreenContent(ranking !== undefined);
  // Drawn from memory (`statsOpeningQueries`, or Stats' top for the period chosen there).
  if (ranking === undefined) return null;
  if (ranking.length === 0) return <NothingPlayedHere period={period} />;
  return <RankedAlbumList ranking={ranking} header={<PeriodLine period={period} />} />;
}

function AllTopArtists({ period }: { period: StatsPeriod }) {
  const ranking = useTopArtists(period, STATS_SEE_ALL);
  useScreenContent(ranking !== undefined);
  // Drawn from memory (`statsOpeningQueries`, or Stats' top for the period chosen there).
  if (ranking === undefined) return null;
  if (ranking.length === 0) return <NothingPlayedHere period={period} />;
  return <RankedArtistList ranking={ranking} header={<PeriodLine period={period} />} />;
}

/** One ranking's full list; a ranking without one yet shows the "gone" state. */
function SeeAllList({ seeAll }: { seeAll: StatsSeeAll | undefined }) {
  const { strings } = useLocalisation();
  switch (seeAll?.ranking) {
    case "songs":
      return <AllTopSongs period={seeAll.period} />;
    case "albums":
      return <AllTopAlbums period={seeAll.period} />;
    case "artists":
      return <AllTopArtists period={seeAll.period} />;
    default:
      return (
        <View style={{ paddingHorizontal: grid.margin }}>
          <EmptyState
            icon={IconChartBar}
            title={strings.stats.rankingGoneTitle}
            message={strings.stats.rankingGoneMessage}
          />
        </View>
      );
  }
}

/** Stats › See all: up to 100 entries of one ranking, for the period selected on Stats. */
export default function StatsSeeAllScreen() {
  const { strings } = useLocalisation();
  const params = useLocalSearchParams<{ ranking: string; period: string }>();
  const seeAll = statsSeeAll(params.ranking, params.period);
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader
        title={
          seeAll === undefined
            ? strings.home.sections.stats
            : strings.stats.rankings[seeAll.ranking]
        }
      />
      <SeeAllList seeAll={seeAll} />
    </View>
  );
}
