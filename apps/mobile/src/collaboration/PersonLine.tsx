import type { ReactNode } from "react";
import { View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { MemberCircle } from "@/catalog/MemberCircle";
import { Text } from "@/components/Text";

/**
 * A person as the Collaboration screen and the invite search list them: a 36dp circle, the name
 * in Body 500 over a Body graphite line (one size per list), and what ends the row.
 */
export function PersonLine({
  initial,
  photoUrl,
  name,
  line,
  end,
}: {
  initial: string;
  photoUrl: string | null;
  name: string;
  line: string | null;
  end: ReactNode;
}) {
  return (
    <View
      className="flex-row items-center"
      style={{ minHeight: grid.row, gap: CELL * 2, paddingVertical: CELL / 2 }}
    >
      <MemberCircle initial={initial} photoUrl={photoUrl} size="sheet" />
      <View className="flex-1">
        <Text variant="body" weight={500} numberOfLines={1}>
          {name}
        </Text>
        {line !== null && (
          <Text variant="body" tone="secondary" numberOfLines={1}>
            {line}
          </Text>
        )}
      </View>
      {end}
    </View>
  );
}
