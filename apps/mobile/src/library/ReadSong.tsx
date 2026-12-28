import { useState, type ReactNode } from "react";
import Animated, { useReducedMotion, type EntryAnimationsValues } from "react-native-reanimated";
import { enterContent } from "@/motion/MotionSlot";

const enterVisible = (frame: EntryAnimationsValues) => {
  "worklet";
  if (
    frame.targetGlobalOriginY >= frame.windowHeight ||
    frame.targetGlobalOriginY + frame.targetHeight <= 0
  )
    return { initialValues: {}, animations: {} };
  return enterContent();
};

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
      entering={last.arrived && !reduced ? enterVisible : undefined}
    >
      {children}
    </Animated.View>
  );
}
