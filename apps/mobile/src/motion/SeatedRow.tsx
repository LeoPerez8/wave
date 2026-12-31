import { useSyncExternalStore, type ComponentProps } from "react";
import Animated from "react-native-reanimated";

import type { RowSeat } from "./rowSeat";

/**
 * The view of a row with a seat. A landing draws it again by itself, and the row in it stays as it
 * was.
 */
export function SeatedRow({
  seat: { drawn },
  style,
  ...props
}: ComponentProps<typeof Animated.View> & { seat: RowSeat }) {
  const back = useSyncExternalStore(drawn.subscribe, drawn.get);
  return <Animated.View {...props} style={[style, { top: -back }]} />;
}
