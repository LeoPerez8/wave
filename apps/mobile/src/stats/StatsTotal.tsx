import { statsListening, type StatsListeningInput } from "@wave/core";
import { useMemo } from "react";
import { useWindowDimensions, View } from "react-native";

import { CELL } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { openHistoryAt, openStatsTimeListened } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";

import { BarChart } from "./BarChart";
import { StatFacts } from "./StatFacts";

/** The block's text at font scale 1 (Title 2, Footnote, the section's title, Caption) and the rest of it. */
const TEXT_HEIGHT = 28 + 18 + 26 + 16;
const FIXED_HEIGHT = CELL * 2 + CELL * 5 + CELL * 1.5 + 112 + CELL / 2;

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
  if (listening === undefined)
    return <View style={{ height: FIXED_HEIGHT + TEXT_HEIGHT * fontScale }} />;
  if (shown === null) return null;
  const { facts, chart } = shown;
  return (
    <View style={{ marginTop: CELL * 2 }}>
      <StatFacts facts={facts} />
      {chart !== null && (
        <TitledSection
          title={strings.statsListening.title}
          open={{
            hint: strings.stats.opens(strings.statsListening.title),
            onPress: () => openStatsTimeListened(listening.period),
          }}
        >
          <BarChart
            bars={chart.bars}
            axis={chart.axis}
            summary={chart.summary}
            onOpen={(index) => {
              const id = chart.bars[index]?.playId;
              if (id != null) openHistoryAt(id);
            }}
          />
        </TitledSection>
      )}
    </View>
  );
}
