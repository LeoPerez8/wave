import { statsPeriodRoute, statsTimeListened, type StatsPeriod } from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { openHistoryAt } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { BarChart } from "@/stats/BarChart";
import { STATS_OPENING_PERIOD, useStatsListening } from "@/stats/hooks";
import { MostListened } from "@/stats/MostListened";
import { StatFacts } from "@/stats/StatFacts";
import { StatsPage } from "@/stats/StatsPage";
import { NothingPlayed, PeriodTabs } from "@/stats/StatsViews";

/** Twice Stats' own chart, near enough. */
const CHART_HEIGHT = 220;

/** Stats › Time listened: a period's bars, its average and the days, months or years with most. */
export default function StatsTimeListenedScreen() {
  const { language, strings } = useLocalisation();
  const params = useLocalSearchParams<{ period?: string }>();
  const [period, setPeriod] = useState<StatsPeriod>(
    statsPeriodRoute(params.period) ?? STATS_OPENING_PERIOD,
  );
  const listening = useStatsListening(period);
  const shown = useMemo(
    () => (listening === undefined ? undefined : statsTimeListened(listening, language)),
    [listening, language],
  );
  const chart = shown?.chart;
  return (
    <StatsPage title={strings.statsListening.title} ready={listening !== undefined}>
      <PeriodTabs period={period} onChange={setPeriod} />
      {shown === null && <NothingPlayed period={period} />}
      {shown && (
        <View style={{ marginTop: CELL * 2, gap: CELL * 4 }}>
          <StatFacts facts={shown.facts} />
          {chart && (
            <BarChart
              bars={chart.bars}
              axis={chart.axis}
              summary={chart.summary}
              height={CHART_HEIGHT}
              onOpen={(index) => {
                const id = chart.bars[index]?.playId;
                if (id != null) openHistoryAt(id);
              }}
            />
          )}
        </View>
      )}
      {listening !== undefined && shown && shown.most.length > 0 && (
        // Its period, not the tab's: the last period's bars stand until the chosen one's are read.
        <TitledSection title={strings.statsListening.most[listening.period]}>
          <MostListened most={shown.most} />
        </TitledSection>
      )}
    </StatsPage>
  );
}
