import type { ReactNode } from "react";
import { View } from "react-native";

import { HeldScrollView } from "@/motion/HeldScrollLock";

import { grid } from "./grid";

/**
 * A short row of covers that scrolls sideways, edge to edge, whose tiles
 * crossfade in place when what a place shows changes (Home's mixes rows).
 * Every tile stays mounted: a recycled `CoverRow` would hand a place's
 * crossfade the next item scrolling in and fade it. For a handful of tiles
 * only; a long row recycles.
 */
export function CrossfadeCoverRow({ children }: { children: ReactNode }) {
  return (
    <View style={{ marginHorizontal: -grid.margin }}>
      <HeldScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        overScrollMode="never"
        contentContainerStyle={{ paddingHorizontal: grid.margin, gap: grid.gutter }}
      >
        {children}
      </HeldScrollView>
    </View>
  );
}
