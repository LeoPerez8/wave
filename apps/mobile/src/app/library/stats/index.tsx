import { useListScroll } from "@/lib/useListScroll";
import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import { HeldAnimatedScrollView } from "@/motion/HeldScrollLock";
import type { StatsPeriod } from "@wave/core";
import { useState } from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { useChromeInset } from "@/chrome/chrome";
import { ScreenHeader } from "@/components/ScreenHeader";
import { StagedSections } from "@/components/StagedSections";
import { openStatsGenre, openStatsSeeAll } from "@/library/routes";
import {
  STATS_OPENING_PERIOD,
  useRecaps,
  useStatsListening,
  useTopAlbums,
  useTopArtists,
  useTopGenres,
  useTopSongs,
} from "@/stats/hooks";
import { GenrePodium } from "@/stats/GenrePodium";
import { StatsTotal } from "@/stats/StatsTotal";
import { StatsPageRows } from "@/stats/StatsPageRows";
import {
  NothingPlayed,
  PeriodTabs,
  RankedAlbums,
  RankedArtists,
  RankedSongs,
  statsSongsContext,
} from "@/stats/StatsViews";
import { RecapsRow } from "@/stats/RecapEntry";
import { PageTopGradient } from "@/pageGradient/PageGradient";

/**
 * A Stats section's height for mounting them across frames: a title and a few
 * rows, short so the first frame fills the screen.
 */
const STATS_SECTION_ESTIMATE = grid.row * 3;

/** Stats: what was played most over a rolling period ending now. */
export default function StatsScreen() {
  const { strings } = useLocalisation();
  const [period, setPeriod] = useState<StatsPeriod>(STATS_OPENING_PERIOD);
  const listening = useStatsListening(period);
  const topSongs = useTopSongs(period);
  useScreenContent(topSongs !== undefined);
  const topAlbums = useTopAlbums(period);
  const topArtists = useTopArtists(period);
  const topGenres = useTopGenres(period);
  const recaps = useRecaps();
  const bottomInset = useChromeInset();

  const { scrollRef } = useListScroll(0);
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={strings.home.sections.stats} />
      <HeldAnimatedScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      >
        <StagedSections name="StatsSections" estimate={STATS_SECTION_ESTIMATE}>
          {recaps !== undefined && recaps.length > 0 && (
            <TitledSection title={strings.stats.recaps} first>
              <RecapsRow recaps={recaps} />
            </TitledSection>
          )}
          <View style={{ marginTop: CELL * 2 }}>
            <PeriodTabs period={period} onChange={setPeriod} />
          </View>
          <StatsTotal listening={listening} />
          {topSongs !== undefined && topSongs.length === 0 && <NothingPlayed period={period} />}
          {topSongs !== undefined && topSongs.length > 0 && (
            <TitledSection
              title={strings.stats.rankings.songs}
              action={{
                label: strings.home.seeAll,
                onPress: () => openStatsSeeAll("songs", period),
              }}
            >
              <RankedSongs ranking={topSongs} context={statsSongsContext(period)} />
            </TitledSection>
          )}
          {topAlbums !== undefined && topAlbums.length > 0 && (
            <TitledSection
              title={strings.stats.rankings.albums}
              action={{
                label: strings.home.seeAll,
                onPress: () => openStatsSeeAll("albums", period),
              }}
            >
              <RankedAlbums ranking={topAlbums} />
            </TitledSection>
          )}
          {topArtists !== undefined && topArtists.length > 0 && (
            <TitledSection
              title={strings.stats.rankings.artists}
              action={{
                label: strings.home.seeAll,
                onPress: () => openStatsSeeAll("artists", period),
              }}
            >
              <RankedArtists ranking={topArtists} />
            </TitledSection>
          )}
          {topGenres !== undefined && topGenres.length > 0 && (
            <TitledSection title={strings.stats.genres}>
              <GenrePodium
                genres={topGenres}
                onOpen={(family) => openStatsGenre(family.key, period)}
              />
            </TitledSection>
          )}
          <StatsPageRows />
        </StagedSections>
      </HeldAnimatedScrollView>
    </View>
  );
}
