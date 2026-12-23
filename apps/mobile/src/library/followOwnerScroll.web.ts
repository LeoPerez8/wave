import type { ScrollView } from "react-native";
import type { AnimatedRef } from "react-native-reanimated";

import type { NativeScrollState } from "./followOwnerScroll";

/**
 * The canvas's stand-in (docs/canvas.md): reanimated registers no scroll events in a browser, so
 * the list's own touches and mouse wheel say when the owner scrolls it.
 */
export const followOwnerScroll = (
  scrollRef: AnimatedRef<ScrollView>,
  _onScrollEvent: unknown,
  scrollState: (state: NativeScrollState) => void,
): (() => void) => {
  const taken = () => scrollState("dragging");
  const letGo = () => scrollState("idle");
  const wheeled = () => {
    taken();
    letGo();
  };
  const stopObserving = scrollRef.observe((tag) => {
    const list: unknown = tag === null ? null : scrollRef.current?.getScrollableNode();
    if (!(list instanceof HTMLElement)) return;
    list.addEventListener("touchstart", taken);
    list.addEventListener("touchend", letGo);
    list.addEventListener("wheel", wheeled);
    return () => {
      list.removeEventListener("touchstart", taken);
      list.removeEventListener("touchend", letGo);
      list.removeEventListener("wheel", wheeled);
    };
  });
  return () => stopObserving?.();
};
