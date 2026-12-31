import { useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";

import { useCheckMove, useRowCheck } from "@/catalog/CheckCell";
import { grid, songRowHeight } from "@/catalog/grid";
import { RankNumber } from "@/catalog/RankNumber";

import { songRowLine } from "./songRowLine";

/**
 * A ranking's numbers, which stay at their places while the keyed song rows move between them.
 * Each is laid out as its row is, and moves aside for a check with it.
 */
export function FixedRankLabels({
  count,
  checkable,
}: {
  count: number;
  /** Whether the row at a place has a check now: its number then stands aside for it. */
  checkable: (index: number) => boolean;
}) {
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute inset-x-0 top-0"
    >
      {Array.from({ length: count }, (_, index) => (
        <RankLabel key={index} index={index} checkable={checkable(index)} />
      ))}
    </View>
  );
}

function RankLabel({ index, checkable }: { index: number; checkable: boolean }) {
  const { fontScale } = useWindowDimensions();
  const { check, beside } = useRowCheck(checkable ? false : undefined, index);
  useCheckMove(check);
  return (
    <View {...songRowLine(songRowHeight(false, fontScale))}>
      <Animated.View style={beside}>
        <RankNumber rank={index + 1} top={index === 0} width={grid.rankCell} />
      </Animated.View>
    </View>
  );
}
