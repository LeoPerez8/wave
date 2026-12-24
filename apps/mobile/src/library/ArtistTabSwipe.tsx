import { settleArtistTabSwipe, type ArtistTab, type ArtistTabEntry } from "@wave/core";
import { useCallback, useLayoutEffect, useRef, type ReactNode } from "react";
import { View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";

import { countInteraction } from "@/lib/interactionCounts";

/**
 * How far a finger travels sideways before the content's swipe takes it, in dp: past a song
 * row's swipe (12dp) and a sideways scroller's own slop, so Your albums, Fans might also like,
 * the kind pills and a row's swipe actions keep their swipe.
 */
const SWIPE_SLOP = 24;

/** A move this far up or down first belongs to the list's scroll. */
const SCROLL_SLOP = 12;

/**
 * Around the artist page's list: a sideways swipe across its content moves to the next or
 * previous tab (Core's `settleArtistTabSwipe`), as a tap on the tab bar would. Only the open
 * tab's list is drawn, and nothing follows the finger, so the pager adds no animation and no
 * second list to the page's first frame (#1599); the tab bar's underline shows the move.
 */
export function ArtistTabSwipe({
  tabs,
  current,
  onChange,
  enabled = true,
  children,
}: {
  tabs: readonly ArtistTabEntry[];
  current: ArtistTab;
  onChange: (tab: ArtistTab) => void;
  /** Off while something else owns sideways moves (a row being dragged to a new place). */
  enabled?: boolean;
  children: ReactNode;
}) {
  const width = useRef(0);
  // The latest tabs, read when a swipe ends, so the gesture isn't made again on each tab change.
  const latest = useRef({ tabs, current, onChange });
  useLayoutEffect(() => {
    latest.current = { tabs, current, onChange };
  });
  const settle = useCallback((translationX: number, velocityX: number) => {
    const { tabs: offered, current: from, onChange: change } = latest.current;
    countInteraction("swipe");
    if (width.current <= 0) return;
    const to = settleArtistTabSwipe({
      tabs: offered.map(({ tab }) => tab),
      from,
      translationX,
      velocityX,
      width: width.current,
    });
    if (to !== from) change(to);
  }, []);
  const pan = usePanGesture({
    enabled,
    activeOffsetX: [-SWIPE_SLOP, SWIPE_SLOP],
    failOffsetY: [-SCROLL_SLOP, SCROLL_SLOP],
    onDeactivate: (event) => {
      "worklet";
      // Taken by a sideways scroller or the list's own scroll: not a swipe between tabs.
      if (event.canceled) return;
      scheduleOnRN(settle, event.translationX, event.velocityX);
    },
  });
  return (
    <GestureDetector gesture={pan}>
      <View
        className="flex-1"
        collapsable={false}
        onLayout={(event) => {
          width.current = event.nativeEvent.layout.width;
        }}
      >
        {children}
      </View>
    </GestureDetector>
  );
}
