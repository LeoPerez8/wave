import type { SharedValue } from "react-native-reanimated";
import { useState, type ReactNode } from "react";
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

/**
 * A section that may have nothing to show, once that's known: pass no [children] then, and it opens
 * its space when it gets some. One that had something from its first read mounts no slot, so
 * Home's opening costs nothing more, and closes at once if it ever runs out.
 */
export function LateShelf({ children }: { children?: ReactNode }) {
  const empty = children === undefined;
  const [opens, setOpens] = useState(empty);
  if (empty && !opens) setOpens(true);
  return opens || empty ? <ShelfSlot>{children}</ShelfSlot> : children;
}
