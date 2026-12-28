import { useReducedMotion } from "@/motion/motionDuration";
import type { LegendListRef } from "@legendapp/list/react-native";
import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import type { ScrollViewProps } from "react-native";
import { useScreenSight } from "@/lib/screenSight";
import { playbackState } from "@/playback/Player";

/** Legend List already includes the new padding in its content length at layout.
 * Keep the last song clear if the listener was at the old end. A finger wins. */
export function useMiniPlayerClearance(
  list: RefObject<LegendListRef | null>,
  {
    contentContainerStyle,
    onTouchStart,
    onTouchEnd,
    onTouchCancel,
    scrollEnabled,
  }: Pick<
    ScrollViewProps,
    "contentContainerStyle" | "onTouchStart" | "onTouchEnd" | "onTouchCancel" | "scrollEnabled"
  >,
) {
  const bottom =
    contentContainerStyle &&
    typeof contentContainerStyle === "object" &&
    "paddingBottom" in contentContainerStyle
      ? contentContainerStyle.paddingBottom
      : undefined;
  const previous = useRef<{ playing: boolean; bottom: typeof bottom } | null>(null);
  const touching = useRef(false);
  const sight = useScreenSight();
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    const before = previous.current;
    const playing = playbackState.get().item !== null;
    previous.current = { playing, bottom };
    if (
      !playing ||
      !before ||
      before.playing ||
      typeof bottom !== "number" ||
      typeof before.bottom !== "number" ||
      bottom <= before.bottom ||
      touching.current ||
      scrollEnabled === false ||
      !sight.visible()
    )
      return;
    const handle = list.current;
    if (!handle) return;
    const { contentLength, scrollLength, scroll } = handle.getState();
    const remaining = contentLength - scrollLength - scroll;
    if (scrollLength > 0 && remaining > 0 && remaining <= bottom - before.bottom + 1)
      void handle.scrollToEnd({ animated: !reduced });
  }, [bottom, list, reduced, scrollEnabled, sight]);
  return useMemo<Pick<ScrollViewProps, "onTouchStart" | "onTouchEnd" | "onTouchCancel">>(
    () => ({
      onTouchStart: (event) => {
        touching.current = true;
        onTouchStart?.(event);
      },
      onTouchEnd: (event) => {
        touching.current = event.nativeEvent.touches.length > 0;
        onTouchEnd?.(event);
      },
      onTouchCancel: (event) => {
        touching.current = false;
        onTouchCancel?.(event);
      },
    }),
    [onTouchStart, onTouchEnd, onTouchCancel],
  );
}
