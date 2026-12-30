import type { SharedValue } from "react-native-reanimated";
import type { ReactNode } from "react";
import { View } from "react-native";

import { grid } from "@/catalog/grid";
import { MotionSlot } from "@/motion/MotionSlot";

/** Clip a closing shelf at screen width so the carousel can still scroll through both margins. */
export function ShelfSlot({
  children,
  heightDelta,
}: {
  children: ReactNode;
  heightDelta?: SharedValue<number>;
}) {
  return (
    <View style={{ marginHorizontal: -grid.margin }}>
      <MotionSlot heightDelta={heightDelta}>
        {children && <View style={{ paddingHorizontal: grid.margin }}>{children}</View>}
      </MotionSlot>
    </View>
  );
}
