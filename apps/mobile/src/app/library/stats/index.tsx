import { useListScroll } from "@/lib/useListScroll";
import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import { HeldAnimatedScrollView } from "@/motion/HeldScrollLock";
import type { StatsPeriod } from "@wave/core";
import { useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { useChromeInset } from "@/chrome/chrome";
import { ScreenHeader, useOverlayHeaderHeight } from "@/components/ScreenHeader";
import { StagedSections } from "@/components/StagedSections";
import { openStatsSeeAll } from "@/library/routes";
import {
  STATS_OPENING_PERIOD,
  useRecaps,
  useTopAlbums,
  useTopArtists,
  useTopGenres,
  useTopSongs,
} from "@/stats/hooks";
import { GenrePodium } from "@/stats/GenrePodium";
import {
  NothingPlayed,
  PeriodTabs,
  RankedAlbums,
  RankedArtists,
  RankedSongs,
  statsSongsContext,
} from "@/stats/StatsViews";
import { RecapsRow } from "@/stats/RecapEntry";
import { statsOpening } from "@/stats/statsOpening";
import { PageTopGradient } from "@/pageGradient/PageGradient";

/** Stats: what was played most over a rolling period ending now. */
export default function StatsScreen() {
  const { strings } = useLocalisation();
  const [period, setPeriod] = useState<StatsPeriod>(STATS_OPENING_PERIOD);
  const topSongs = useTopSongs(period);
  useScreenContent(topSongs !== undefined);
  const topAlbums = useTopAlbums(period);
  const topArtists = useTopArtists(period);
  const topGenres = useTopGenres(period);
  const recaps = useRecaps();
  const bottomInset = useChromeInset();
  const { height, fontScale } = useWindowDimensions();
  const viewport = height - useOverlayHeaderHeight();
  const opening = statsOpening({
    viewport,
    fontScale,
    recaps: recaps !== undefined && recaps.length > 0,
    songs: topSongs?.length,
    albums: topAlbums?.length,
    artists: topArtists?.length,
    genres: topGenres?.length,
  });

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
        <StagedSections
          name="StatsSections"
          estimate={(index) => opening.estimates[index] ?? 0}
          viewport={viewport}
          topDown
        >
          {recaps !== undefined && recaps.length > 0 && (
            <TitledSection title={strings.stats.recaps} first>
              <RecapsRow recaps={recaps} />
            </TitledSection>
          )}
          <PeriodTabs period={period} onChange={setPeriod} />
          {topSongs !== undefined && topSongs.length === 0 && <NothingPlayed period={period} />}
          {topSongs !== undefined && topSongs.length > 0 && (
            <TitledSection
              title={strings.stats.rankings.songs}
              action={{
                label: strings.home.seeAll,
                onPress: () => openStatsSeeAll("songs", period),
              }}
            >
              <RankedSongs
                ranking={topSongs}
                context={statsSongsContext(period)}
                firstRows={opening.songRows}
              />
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
              <GenrePodium genres={topGenres} />
            </TitledSection>
          )}
        </StagedSections>
      </HeldAnimatedScrollView>
    </View>
  );
}
