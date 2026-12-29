import { createContext, useCallback, useMemo, useState } from "react";
import { StyleSheet } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";

import { closeOverlay, removeOverlay, type OverlayEntry } from "./overlay";
import { useEnterAndLeave } from "./useEnterAndLeave";

export const OverlayFillProgress = createContext<SharedValue<number> | null>(null);

/** Whether what fills the window has come in: a screen reader can only be moved to what shows. */
export const OverlayFillEntered = createContext(false);

/**
 * An overlay that draws the whole window itself (`OverlayRequest.fills`), with no veil or glass
 * card: it fades in and out as a card does, at once under reduce motion.
 */
export function OverlayFill({ entry, frontmost }: { entry: OverlayEntry; frontmost: boolean }) {
  const { id, request, closing } = entry;
  const [shown, setShown] = useState(false);
  const entered = useCallback(() => setShown(true), []);
  const progress = useEnterAndLeave({
    id,
    ready: true,
    duration: request.fillMotionMs,
    leaving: closing,
    remove: removeOverlay,
    entered,
  });
  const style = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const content = useMemo(() => request.render(() => closeOverlay(id)), [request, id]);
  return (
    <Animated.View
      testID="overlay-fill"
      style={[StyleSheet.absoluteFill, request.fillMotionMs === undefined && style]}
      pointerEvents={closing ? "none" : "auto"}
      importantForAccessibility={frontmost ? "auto" : "no-hide-descendants"}
    >
      <OverlayFillEntered value={shown}>
        <OverlayFillProgress value={progress}>{content}</OverlayFillProgress>
      </OverlayFillEntered>
    </Animated.View>
  );
}
