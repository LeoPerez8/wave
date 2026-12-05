import { View } from "react-native";

import { Text } from "@/components/Text";

import { grid } from "./grid";

/**
 * The number cell of a numbered row (a track number, or a ranking's number):
 * graphite tabular figures, the top entry of a ranking in ember.
 */
export function RankNumber({ rank, top }: { rank: number; top: boolean }) {
  return (
    <View className="items-center" style={{ width: grid.stateCell }}>
      <Text variant="body" weight={top ? 500 : 400} tone={top ? "highlight" : "secondary"} tabular>
        {rank}
      </Text>
    </View>
  );
}
