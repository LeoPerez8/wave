import { useWindowDimensions, View } from "react-native";

import { CheckSpace, useCheck } from "@/catalog/CheckCell";
import { grid, songRowHeight } from "@/catalog/grid";
import { RankNumber } from "@/catalog/RankNumber";

import { ROW_GAP, songRowLine } from "./songRowLine";

/**
 * A ranking's numbers, which stay at their places while the keyed song rows move between them.
 * Each is laid out as its row is, the room of a check included.
 */
export function FixedRankLabels({
  count,
  checkable,
}: {
  count: number;
  /** Whether the row at a place has a check now: its number then makes room for it. */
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
  const check = useCheck(checkable ? false : undefined, index);
  return (
    <View {...songRowLine(songRowHeight(false, fontScale))}>
      {check && <CheckSpace check={check} gap={ROW_GAP} empty />}
      <RankNumber rank={index + 1} top={index === 0} width={grid.rankCell} />
    </View>
  );
}
