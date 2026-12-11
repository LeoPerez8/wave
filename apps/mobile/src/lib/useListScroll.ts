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
export const useListScroll = (initialOffset: number, pushedOnly = false) => {
  const scrollRef = useAnimatedRef<ScrollView>();
  const scroll = useScrollOffset(scrollRef, useSharedValue(initialOffset));
  usePageListOffset(scroll, initialOffset, pushedOnly);
  const listRef = scrollRef as AnimatedRef<ScrollView> & RefObject<ScrollView | null>;
  const legendProps = { refScrollView: listRef, scrollEventThrottle: 16 } as const;
  return {
    legendProps,
    scrollRef: listRef,
    scroll,
    listProps: { animated: true, ...legendProps } as const,
  };
};

/** Share the offset of a list that already tracks its own drag. */
export function usePageListOffset(
  scroll: SharedValue<number>,
  initialOffset: number,
  pushedOnly = false,
) {
  const scope = usePageScroll();
  const pageStart = usePageScrollStart();
  const pageScroll = pushedOnly && pageStart === null ? null : scope;
  useLayoutEffect(() => {
    pageStart?.set(initialOffset);
  }, [pageStart, initialOffset]);
  useAnimatedReaction(
    () => scroll.get(),
    (offset) => pageScroll?.set(offset),
  );
}
