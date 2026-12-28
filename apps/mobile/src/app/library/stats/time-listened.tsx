import { statsPeriodRoute, statsTimeListened, type StatsPeriod } from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { View } from "react-native";

import { MotionSlot } from "@/motion/MotionSlot";
import { CELL } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { openHistoryAt } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { BarChart } from "@/stats/BarChart";
import { useFirstListedPlay } from "@/stats/firstPlayRead";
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
  const firstPlay = useFirstListedPlay();
  const shown = useMemo(
    () => (listening === undefined ? undefined : statsTimeListened(listening, firstPlay, language)),
    [listening, firstPlay, language],
  );
  const chart = shown?.chart;
  return (
    <StatsPage title={strings.statsListening.title} ready={listening !== undefined}>
      <PeriodTabs period={period} onChange={setPeriod} />
      {/* The period read, not the tab's: the last one's plays stand until the chosen one's are read. */}
      <MotionSlot swapKey={listening?.period}>
        {listening !== undefined && shown === null && <NothingPlayed period={listening.period} />}
        {shown && (
          <View style={{ marginTop: CELL * 2 }}>
            <StatFacts facts={shown.facts} />
          </View>
        )}
      </MotionSlot>
      <MotionSlot>
        {chart && listening && (
          <View style={{ marginTop: CELL * 4 }}>
            <BarChart
              period={listening.period}
              bars={chart.bars}
              axis={chart.axis}
              summary={chart.summary}
              height={CHART_HEIGHT}
              onOpen={(index) => {
                const id = chart.bars[index]?.playId;
                if (id != null) openHistoryAt(id);
              }}
            />
          </View>
        )}
      </MotionSlot>
      <MotionSlot swapKey={listening?.period}>
        {listening !== undefined && shown && shown.most.length > 0 && (
          <TitledSection title={strings.statsListening.most[listening.period]}>
            <MostListened most={shown.most} />
          </TitledSection>
        )}
      </MotionSlot>
    </StatsPage>
  );
}
