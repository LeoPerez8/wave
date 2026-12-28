import { statsListening, type StatsListeningInput } from "@wave/core";
import { useMemo } from "react";
import { useWindowDimensions, View } from "react-native";

import { MotionSlot } from "@/motion/MotionSlot";
import { CELL } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { openHistoryAt, openStatsTimeListened } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";

import { BarChart } from "./BarChart";
import { StatFacts } from "./StatFacts";

/** The block's text at font scale 1 (Title 2, Footnote, the section's title, Caption) and the rest of it. */
const FACTS_TEXT = 28 + 18;
const CHART_TEXT = 26 + 16;
const CHART_HEIGHT = CELL * 5 + CELL * 1.5 + 112 + CELL / 2;

/**
 * Stats' opening: the chosen period's time listened and plays, then its bars of time listened. A
 * bar opens Listening History at its latest play, and the title the Time listened page. Room is kept until the first reading answers,
 * so the rankings under it don't move.
 */
export function StatsTotal({ listening }: { listening: StatsListeningInput | undefined }) {
  const { language, strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const shown = useMemo(
    () => (listening === undefined ? null : statsListening(listening, language)),
    [listening, language],
  );
  const chart = shown?.chart;
  return (
    <>
      <MotionSlot swapKey={listening?.period}>
        {listening === undefined ? (
          <View style={{ height: CELL * 2 + FACTS_TEXT * fontScale }} />
        ) : (
          shown && (
            <View style={{ marginTop: CELL * 2 }}>
              <StatFacts facts={shown.facts} />
            </View>
          )
        )}
      </MotionSlot>
      <MotionSlot>
        {listening === undefined ? (
          <View style={{ height: CHART_HEIGHT + CHART_TEXT * fontScale }} />
        ) : (
          chart && (
            <TitledSection
              title={strings.statsListening.title}
              open={{
                hint: strings.stats.opens(strings.statsListening.title),
                onPress: () => openStatsTimeListened(listening.period),
              }}
            >
              <BarChart
                period={listening.period}
                bars={chart.bars}
                axis={chart.axis}
                summary={chart.summary}
                onOpen={(index) => {
                  const id = chart.bars[index]?.playId;
                  if (id != null) openHistoryAt(id);
                }}
              />
            </TitledSection>
          )
        )}
      </MotionSlot>
    </>
  );
}
