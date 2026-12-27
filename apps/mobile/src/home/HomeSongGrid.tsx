import type { ReactNode } from "react";
import { View } from "react-native";

import { SONG_GRID_GAP } from "./homeOpening";

/**
 * A fractional Android layout can round the row narrower than the sum of its tiles.
 * Keep the computed number of columns even then, leaving only the last row short.
 */
export function HomeSongGrid({
  columns,
  width,
  minHeight,
  children,
}: {
  columns: number;
  width: number;
  minHeight?: number | undefined;
  children: readonly ReactNode[];
}) {
  const rows = [];
  for (let first = 0; first < children.length; first += columns) {
    rows.push(
      <View key={first} style={{ flexDirection: "row", gap: SONG_GRID_GAP }}>
        {children.slice(first, first + columns)}
      </View>,
    );
  }
  return <View style={{ width, minHeight, gap: SONG_GRID_GAP }}>{rows}</View>;
}
