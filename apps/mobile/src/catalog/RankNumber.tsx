import { View } from "react-native";

import { Text } from "@/components/Text";

import { grid } from "./grid";

/**
 * The number cell of a numbered row (a track number, or a ranking's number):
 * graphite tabular figures, the top entry of a ranking in ember. [width] is the cell's, a
 * numbered row's by default.
 */
export function RankNumber({
  rank,
  top,
  width = grid.stateCell,
}: {
  rank: number | undefined;
  top: boolean;
  width?: number;
}) {
  return (
    <View className="items-center" style={{ width }}>
      <Text variant="body" weight={top ? 500 : 400} tone={top ? "highlight" : "secondary"} tabular>
        {rank}
      </Text>
    </View>
  );
}
