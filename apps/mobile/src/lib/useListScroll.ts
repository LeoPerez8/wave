import { useLayoutEffect, type RefObject } from "react";
import type { ScrollView } from "react-native";
import {
  useAnimatedReaction,
  useAnimatedRef,
  useScrollOffset,
  useSharedValue,
  type AnimatedRef,
  type SharedValue,
} from "react-native-reanimated";

import { usePageScroll, usePageScrollStart } from "@/pageGradient/pageScroll";

/**
 * A list's scroll on the UI thread, from [initialOffset] (where it opens). The
 * list spreads [listProps]. It is the page's main list: its scroll also moves the
 * page-top gradient and shrinks the header's title (`usePageScroll`), which stays full size
 * until the list scrolls past [initialOffset] (`usePageScrollStart`).
 */
export const useListScroll = (initialOffset: number) => {
  const scrollRef = useAnimatedRef<ScrollView>();
  const scroll = useScrollOffset(scrollRef, useSharedValue(initialOffset));
  usePageListOffset(scroll, initialOffset);
  const listRef = scrollRef as AnimatedRef<ScrollView> & RefObject<ScrollView | null>;
  return {
    scrollRef: listRef,
    scroll,
    listProps: { animated: true, refScrollView: listRef, scrollEventThrottle: 16 } as const,
  };
};

/** Share the offset of a list that already tracks its own drag. */
export function usePageListOffset(scroll: SharedValue<number>, initialOffset: number) {
  const pageScroll = usePageScroll();
  const pageStart = usePageScrollStart();
  useLayoutEffect(() => {
    pageStart?.set(initialOffset);
  }, [pageStart, initialOffset]);
  useAnimatedReaction(
    () => scroll.get(),
    (offset) => pageScroll?.set(offset),
  );
}
