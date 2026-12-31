import { useListScroll } from "@/lib/useListScroll";
import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import { endFlight } from "@/motion/flight";
import { FlightStage } from "@/motion/flightScene";
import { usePageFlight } from "@/motion/pageFlight";
import { HeldAnimatedScrollView } from "@/motion/HeldScrollLock";
import { statsPeriodRoute, type StatsPeriod, type StatsRanking } from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { useChromeInset } from "@/chrome/chrome";
import { ScreenHeader } from "@/components/ScreenHeader";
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
import { StatsTotal } from "@/stats/StatsTotal";
import { NothingPlayed, PeriodTabs } from "@/stats/StatsViews";
import { RecapsRow } from "@/stats/RecapEntry";
import { PageTopGradient } from "@/pageGradient/PageGradient";

/**
 * A Stats section's height for mounting them across frames: a title and a few
 * rows, short so the first frame fills the screen.
 */
const STATS_SECTION_ESTIMATE = grid.row * 3;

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
  const bottomInset = useChromeInset();
  /** The sections over the last two charts have their height, so these know how far they are. */
  const ready =
    recaps !== undefined &&
    listening !== undefined &&
    topSongs !== undefined &&
    genres !== undefined;

  const { scrollRef, scroll } = useListScroll(0);
  const flight = usePageFlight();
  const choose = (next: StatsPeriod) => {
    // Home's week has no curve to come back from once another period is on screen.
    endFlight(flight);
    setPeriod(next);
  };
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <FlightStage flight={flight} />
      <ScreenHeader title={strings.home.sections.stats} titleFlight={flight} />
      <HeldAnimatedScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      >
        <StagedSections name="StatsSections" estimate={STATS_SECTION_ESTIMATE}>
          <ShelfSlot>
            {recaps !== undefined && recaps.length > 0 && (
              <TitledSection title={strings.stats.recaps} first>
                <RecapsRow recaps={recaps} />
              </TitledSection>
            )}
          </ShelfSlot>
          <View style={{ marginTop: CELL * 2 }}>
            <PeriodTabs period={period} onChange={choose} />
          </View>
          <StatsTotal listening={listening} flight={flight} />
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
      </HeldAnimatedScrollView>
    </View>
  );
}
