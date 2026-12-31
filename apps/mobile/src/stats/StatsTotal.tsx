import { statsListening, type StatsListeningInput } from "@wave/core";
import { useMemo } from "react";
import { useWindowDimensions, View } from "react-native";

import { MotionSlot } from "@/motion/MotionSlot";
import { CELL } from "@/catalog/grid";
import { useLocalisation } from "@/localisation/localisation";

import { ListeningCurve } from "./ListeningCurve";
import { StatFacts } from "./StatFacts";

/** Reserve the date, two figures, chart and axis while the opening read settles. */
export function StatsTotal({
  listening,
  flight = "",
}: {
  listening: StatsListeningInput | undefined;
  /** The flight from Home's week, whose bars become the curve of the same seven days. */
  flight?: string;
}) {
  const { language } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const shown = useMemo(
    () => listening && statsListening(listening, language),
    [listening, language],
  );
  return (
    <MotionSlot swapKey={listening?.period}>
      {listening === undefined ? (
        <View style={{ height: CELL * 6 + 128 + (26 + 34 + 18 + 16) * fontScale }} />
      ) : (
        shown &&
        (shown.chart ? (
          <ListeningCurve
            key={listening.period}
            listening={listening}
            chart={shown.chart}
            flight={listening.period === "week" ? flight : ""}
          />
        ) : (
          <View style={{ marginTop: CELL * 2 }}>
            <StatFacts facts={shown.facts} />
          </View>
        ))
      )}
    </MotionSlot>
  );
}
