import type { SongStatsFigure } from "@wave/core";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";

/** Figures two to a row: each value over what it counts, read together. */
export function StatFacts({ facts }: { facts: readonly SongStatsFigure[] }) {
  return (
    <View className="flex-row flex-wrap" style={{ rowGap: CELL * 2 }}>
      {facts.map(({ value, spoken, label }) => (
        <View
          key={label}
          accessible
          accessibilityLabel={`${label}, ${spoken}`}
          style={{ width: "50%", paddingRight: CELL }}
        >
          <Text variant="title2" weight={500} tabular>
            {value}
          </Text>
          <Text variant="footnote" tone="secondary">
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}
