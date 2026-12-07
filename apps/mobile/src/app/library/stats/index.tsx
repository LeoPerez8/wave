import { useLocalisation } from "@/localisation/localisation";
import { useScreenContent } from "@/lib/screenTiming";
import { HeldScrollView } from "@/motion/HeldScrollLock";
import type { StatsPeriod } from "@wave/core";
import { useState } from "react";
import { View } from "react-native";

import { EntryRow } from "@/catalog/EntryRow";
import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { TitledSection } from "@/catalog/TitledSection";
import { useChromeInset } from "@/chrome/chrome";
import { ScreenHeader } from "@/components/ScreenHeader";
import { StagedSections } from "@/components/StagedSections";
import { openStatsSeeAll } from "@/library/routes";
import { router } from "@/lib/timingRouter";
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
  RecapsRow,
  RankedAlbums,
  RankedArtists,
  RankedSongs,
  statsSongsContext,
} from "@/stats/StatsViews";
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
  const topSongs = useTopSongs(period);
  useScreenContent(topSongs !== undefined);
  const topAlbums = useTopAlbums(period);
  const topArtists = useTopArtists(period);
  const topGenres = useTopGenres(period);
  const recaps = useRecaps();
  const bottomInset = useChromeInset();

  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={strings.home.sections.stats} />
      <HeldScrollView
        contentContainerStyle={{ paddingHorizontal: grid.margin, paddingBottom: bottomInset }}
      >
        <StagedSections name="StatsSections" estimate={STATS_SECTION_ESTIMATE}>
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
              <GenrePodium genres={topGenres} />
            </TitledSection>
          )}
          {/* Prototype for #1710: listening history lives here, at the end of Stats. */}
          <View style={{ paddingTop: CELL * 6 }}>
            <Hairline />
            <EntryRow
              label={strings.settings.pages.history}
              onPress={() => router.push("/settings/history")}
            />
          </View>
        </StagedSections>
      </HeldScrollView>
    </View>
  );
}
