import IconChartBar from "@tabler/icons-react-native/IconChartBar";
import { statsPeriodRoute, type GenreFamily, type StatsPeriod } from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { EmptyState } from "@/components/EmptyState";
import { StagedSections } from "@/components/StagedSections";
import { openStatsGenre } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { Arrival } from "@/motion/Arrival";
import { GenreMonths } from "@/stats/GenreMonths";
import { useGenreMonths } from "@/stats/genreMonthsRead";
import { GenrePodium } from "@/stats/GenrePodium";
import { GenreShares } from "@/stats/GenreShares";
import { STATS_OPENING_PERIOD, usePeriodOf, useStatsGenres } from "@/stats/hooks";
import { StatsPage } from "@/stats/StatsPage";
import { PeriodTabs } from "@/stats/StatsViews";

/** A section's height for mounting them across frames, erring short. */
const SECTION_ESTIMATE = grid.row * 3;

/** Stats › Genres: a period's podium and every family's share, then the last 12 months by month. */
export default function StatsGenresScreen() {
  const { strings } = useLocalisation();
  const params = useLocalSearchParams<{ period?: string }>();
  const [period, setPeriod] = useState<StatsPeriod>(
    statsPeriodRoute(params.period) ?? STATS_OPENING_PERIOD,
  );
  const genres = useStatsGenres(period);
  const genresPeriod = usePeriodOf(genres, period);
  const months = useGenreMonths();
  const text = strings.stats.genre;
  const openGenre = (family: GenreFamily) => openStatsGenre(family.key, genresPeriod);
  return (
    <StatsPage title={strings.stats.genres} ready={genres !== undefined}>
      <PeriodTabs period={period} onChange={setPeriod} />
      <Arrival>
        {genres !== undefined && (
          <StagedSections name="GenresSections" estimate={SECTION_ESTIMATE}>
            {genres.length === 0 ? (
              <EmptyState
                icon={IconChartBar}
                title={strings.statsTaste.notEnough}
                message={strings.stats.countedHint}
              />
            ) : (
              <View style={{ marginTop: CELL * 2 }}>
                <GenrePodium genres={genres} onOpen={openGenre} />
              </View>
            )}
            {genres.length > 0 && (
              <TitledSection title={text.all}>
                <GenreShares genres={genres} onOpen={openGenre} />
              </TitledSection>
            )}
            {months != null && (
              <TitledSection title={text.months}>
                <GenreMonths genres={months} />
              </TitledSection>
            )}
          </StagedSections>
        )}
      </Arrival>
    </StatsPage>
  );
}
