import type { StatsMostListened } from "@wave/core";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { RankNumber } from "@/catalog/RankNumber";
import { Text } from "@/components/Text";
import { openHistoryAt } from "@/library/routes";
import { Press } from "@/motion/Press";

/** The days, months or years with most music, ranked: each opens Listening History there. */
export function MostListened({ most }: { most: readonly StatsMostListened[] }) {
  return (
    <View>
      {most.map(({ name, time, openLabel, playId }, index) => (
        <Press
          key={playId}
          accessibilityRole="button"
          accessibilityLabel={openLabel}
          haptic="selection"
          onPress={() => openHistoryAt(playId)}
        >
          <View
            className="flex-row items-center"
            style={{ minHeight: grid.libraryEntry, gap: CELL }}
          >
            <RankNumber rank={index + 1} top={index === 0} />
            <Text variant="body" className="flex-1">
              {name}
            </Text>
            <Text variant="subheadline" tone="secondary" tabular>
              {time}
            </Text>
          </View>
        </Press>
      ))}
    </View>
  );
}
