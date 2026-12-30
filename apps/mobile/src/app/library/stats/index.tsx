import { useListScroll } from "@/lib/useListScroll";
import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import { HeldAnimatedScrollView } from "@/motion/HeldScrollLock";
import type { StatsPeriod, StatsRanking } from "@wave/core";
import { useState } from "react";
import { useWindowDimensions, View } from "react-native";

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
import { GenrePodium } from "@/stats/GenrePodium";
import { MostPlayed } from "@/stats/MostPlayed";
import { NearScreen } from "@/stats/NearScreen";
import { DiscoverySection, HoursSection } from "@/stats/StatsChartSections";
import { StatsPageCards } from "@/stats/StatsPageCards";
import { statsScreenLayout, type StatsSectionKind } from "@/stats/statsSectionLayout";
import { StatsTotal } from "@/stats/StatsTotal";
import { NothingPlayed, PeriodTabs } from "@/stats/StatsViews";
import { RecapsRow } from "@/stats/RecapEntry";
import { PageTopGradient } from "@/pageGradient/PageGradient";

/** Stats: the best of each of its pages, over a rolling period ending now, and the way into them. */
export default function StatsScreen() {
  const { strings } = useLocalisation();
  const { fontScale, height } = useWindowDimensions();
  const [period, setPeriod] = useState<StatsPeriod>(STATS_OPENING_PERIOD);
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

  const showRecaps = recaps !== undefined && recaps.length > 0;
  const showTopSongs = topSongs !== undefined && topSongs.length > 0;
  const showGenres = genres !== undefined && genres.length > 0;
  const kinds: StatsSectionKind[] = [];
  if (showRecaps) kinds.push("recaps");
  kinds.push("periods", "total");
  if (topSongs?.length === 0) kinds.push("nothing");
  kinds.push("cards");
  if (showTopSongs) kinds.push("mostPlayed");
  if (showGenres) kinds.push("genres");
  kinds.push("hours", "discovery");
  const layout = statsScreenLayout(kinds, fontScale, height, topSongs?.length ?? 0);

  const { scrollRef, scroll } = useListScroll(0);
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={strings.home.sections.stats} />
      <HeldAnimatedScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      >
        <StagedSections name="StatsSections" estimate={(index) => layout.estimates[index] ?? 0}>
          {showRecaps && (
            <TitledSection title={strings.stats.recaps} first>
              <RecapsRow recaps={recaps} />
            </TitledSection>
          )}
          <View style={{ marginTop: CELL * 2 }}>
            <PeriodTabs period={period} onChange={setPeriod} />
          </View>
          <StatsTotal listening={listening} />
          {topSongs?.length === 0 && <NothingPlayed period={songsPeriod} />}
          <NearScreen scroll={scroll} ready={ready}>
            {(near) => <StatsPageCards near={near} />}
          </NearScreen>
          {showTopSongs && (
            <MostPlayed
              songs={topSongs}
              period={period}
              ranking={ranking}
              onRanking={setRanking}
              firstSongRows={layout.topSongRows}
            />
          )}
          {showGenres && (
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
