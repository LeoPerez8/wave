import { useListScroll } from "@/lib/useListScroll";
import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import { useTransitionOver } from "@/lib/useTransitionOver";
import { statsPeriodRoute, type StatsPeriod, type StatsRanking } from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { CELL } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { ScreenHeader, useOverlayHeaderHeight } from "@/components/ScreenHeader";
import { StagedSections } from "@/components/StagedSections";
import { openStatsGenre, openStatsGenres } from "@/library/routes";
import {
  STATS_OPENING_PERIOD,
  usePeriodOf,
  useRecaps,
  useStatsGenres,
  useStatsListening,
  useTopSongs,
} from "@/stats/hooks";
import { ShelfSlot } from "@/home/ShelfSlot";
import { GenrePodium } from "@/stats/GenrePodium";
import { MostPlayed } from "@/stats/MostPlayed";
import { NearScreen } from "@/stats/NearScreen";
import { DiscoverySection, HoursSection } from "@/stats/StatsChartSections";
import { StatsPageCards } from "@/stats/StatsPageCards";
import { StatsScroll } from "@/stats/StatsScroll";
import { StatsTotal } from "@/stats/StatsTotal";
import { NothingPlayed, PeriodTabs } from "@/stats/StatsViews";
import { RecapsRow } from "@/stats/RecapEntry";
import { PageTopGradient } from "@/pageGradient/PageGradient";

/** About how tall the sections are, erring short, so the page's first frame has those in sight. */
const ROOM = { recaps: 168, tabs: 48, total: 264, cards: 200, rest: 200 };

/** Stats: the best of each of its pages, over a rolling period ending now, and the way into them. */
export default function StatsScreen() {
  const { strings } = useLocalisation();
  const params = useLocalSearchParams<{ period?: string }>();
  const [period, setPeriod] = useState<StatsPeriod>(
    statsPeriodRoute(params.period) ?? STATS_OPENING_PERIOD,
  );
  const [ranking, setRanking] = useState<StatsRanking>("songs");
  const listening = useStatsListening(period);
  const topSongs = useTopSongs(period);
  const songsPeriod = usePeriodOf(topSongs, period);
  useScreenContent(topSongs !== undefined);
  const genres = useStatsGenres(period);
  const genresPeriod = usePeriodOf(genres, period);
  const recaps = useRecaps();
  /** The sections over the last two charts have their height, so these know how far they are. */
  const ready =
    recaps !== undefined &&
    listening !== undefined &&
    topSongs !== undefined &&
    genres !== undefined;

  const list = useListScroll(0);
  const { scroll } = list;
  const arrived = useTransitionOver();
  const viewport = useWindowDimensions().height - useOverlayHeaderHeight();
  const rooms = [
    recaps !== undefined && recaps.length > 0 ? ROOM.recaps : 0,
    ROOM.tabs,
    ROOM.total,
    // Nothing played's slot, empty over what was.
    ...(topSongs === undefined ? [] : [0]),
    ROOM.cards,
  ];
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={strings.home.sections.stats} />
      <StatsScroll list={list}>
        <StagedSections
          name="StatsSections"
          estimate={(index) => rooms[index] ?? ROOM.rest}
          viewport={viewport}
          waitFor={arrived}
        >
          <ShelfSlot>
            {recaps !== undefined && recaps.length > 0 && (
              <TitledSection title={strings.stats.recaps} first>
                <RecapsRow recaps={recaps} />
              </TitledSection>
            )}
          </ShelfSlot>
          <View style={{ marginTop: CELL * 2 }}>
            <PeriodTabs period={period} onChange={setPeriod} />
          </View>
          <StatsTotal listening={listening} />
          {/* Each mounts its slot with its first read, so only a change of period moves it. */}
          {topSongs !== undefined && (
            <ShelfSlot>{topSongs.length === 0 && <NothingPlayed period={songsPeriod} />}</ShelfSlot>
          )}
          <NearScreen scroll={scroll} ready={ready}>
            {(near) => <StatsPageCards near={near} />}
          </NearScreen>
          {topSongs !== undefined && (
            <ShelfSlot>
              {topSongs.length > 0 && (
                <MostPlayed
                  songs={topSongs}
                  period={period}
                  ranking={ranking}
                  onRanking={setRanking}
                />
              )}
            </ShelfSlot>
          )}
          {genres !== undefined && (
            <ShelfSlot>
              {genres.length > 0 && (
                <TitledSection
                  title={strings.stats.genres}
                  open={{
                    hint: strings.stats.opens(strings.stats.genres),
                    onPress: () => openStatsGenres(period),
                  }}
                >
                  <GenrePodium
                    genres={genres}
                    onOpen={(family) => openStatsGenre(family.key, genresPeriod)}
                  />
                </TitledSection>
              )}
            </ShelfSlot>
          )}
          <NearScreen scroll={scroll} ready={ready}>
            {(near) => <HoursSection near={near} />}
          </NearScreen>
          <NearScreen scroll={scroll} ready={ready}>
            {(near) => <DiscoverySection near={near} />}
          </NearScreen>
        </StagedSections>
      </StatsScroll>
    </View>
  );
}
