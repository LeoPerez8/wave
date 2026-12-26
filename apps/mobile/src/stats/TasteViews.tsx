import type { PlaysByDecade } from "@wave/core";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { openStatsDecade } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";

import { BarChart } from "./BarChart";

/** The musical age: the number, and nothing that explains it. */
export function MusicalAge({ age }: { age: number }) {
  const { yearsOld } = useLocalisation().strings.statsTaste;
  return (
    <View
      accessible
      accessibilityLabel={`${age} ${yearsOld}`}
      className="flex-row items-end"
      style={{ gap: CELL * 1.5 }}
    >
      <Text variant="index" tabular>
        {age}
      </Text>
      <Text variant="title3" style={{ paddingBottom: CELL }}>
        {yearsOld}
      </Text>
    </View>
  );
}

/** Plays by decade of release, the one heard most at full colour. A bar opens its songs. */
export function DecadesHeard({ decades }: { decades: PlaysByDecade }) {
  const { strings } = useLocalisation();
  const text = strings.statsTaste;
  const { bars, strongest, percent } = decades;
  const most = bars[strongest]!.decade;
  return (
    <View style={{ gap: CELL * 1.5 }}>
      <Text variant="body">{text.mostHeard(percent, most)}</Text>
      <BarChart
        bars={bars.map(({ decade, plays }) => ({
          value: plays,
          openLabel: plays === 0 ? undefined : text.openDecade(decade, strings.stats.plays(plays)),
        }))}
        axis={bars.map(({ decade }) => String(decade % 100).padStart(2, "0"))}
        summary={text.decadesSummary(bars[0]!.decade, bars.at(-1)!.decade, percent, most)}
        strong={strongest}
        onOpen={(index) => openStatsDecade(bars[index]!.decade)}
      />
    </View>
  );
}
