import { useReducedMotion } from "@/motion/motionDuration";
import { useState, type ReactNode } from "react";
import Animated from "react-native-reanimated";
import { enterContent } from "@/motion/MotionSlot";

/** A paged row can change under the same finger, or be reused for another song.
 * Only the former replaces a placeholder the listener has already seen. */
export function ReadSong({
  id,
  ready,
  opening = false,
  children,
}: {
  id: number;
  ready: boolean;
  /** The order was read after opening and the first page may already be in memory. */
  opening?: boolean;
  children?: ReactNode;
}) {
  const reduced = useReducedMotion();
  const [last, setLast] = useState({ id, ready, arrived: opening && ready });
  if (last.id !== id || last.ready !== ready)
    setLast({ id, ready, arrived: last.id === id && ready });
  return (
    <Animated.View
      key={ready ? "song" : "placeholder"}
      entering={last.arrived && !reduced ? enterContent : undefined}
    >
      {children}
    </Animated.View>
  );
}
