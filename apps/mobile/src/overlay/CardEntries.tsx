import { cardListOverflows } from "@wave/core";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ScrollView, View, type ScrollViewInstance } from "react-native";

import { ScrollView as GestureScrollView, type PanGesture } from "react-native-gesture-handler";
import type { Measurable } from "@/motion/measureRect";

import { useOverlayFlow } from "./flow";

type Props = {
  /** The entries in their logical order, first one first (screen readers read them so). */
  children: ReactNode;
  /** Ref for the list's viewport, e.g. slide to choose's `trackList`. */
  listRef?: ((node: Measurable | null) => void) | undefined;
  /** A sheet gets first refusal at the top, and yields to the list on upward scroll. */
  sheetPan?: PanGesture | undefined;
  onAtTopChange?: ((atTop: boolean) => void) | undefined;
  /** Reports real overflow after layout, including font-size and window changes. */
  onOverflowChange?: ((overflows: boolean) => void) | undefined;
};

/**
 * A card's list of choices, run from the edge nearest the finger that opened
 * it: top down, or bottom up when the card opened above the finger (give each
 * entry its hairline with Core `entryDivider`). Scrolls only where the card
 * can't fit every entry (small windows, landscape), and then opens scrolled
 * to the first entry. Entries that fit sit in a plain view: a menu that fits
 * builds no scroll view (#1642).
 */
export function CardEntries({
  children,
  listRef,
  onOverflowChange,
  onAtTopChange,
  sheetPan,
}: Props) {
  const up = useOverlayFlow() === "up";
  const scroll = useRef<ScrollViewInstance>(null);
  const size = useRef({ content: 0, viewport: 0 });
  const [scrolls, setScrolls] = useState(false);
  const measure = (part: "content" | "viewport", height: number) => {
    size.current[part] = height;
    const overflows = cardListOverflows(size.current.content, size.current.viewport);
    onOverflowChange?.(overflows);
    if (overflows) setScrolls(true);
    if (up) scroll.current?.scrollToEnd({ animated: false });
  };

  useEffect(() => {
    if (up) scroll.current?.scrollToEnd({ animated: false });
  }, [up, scrolls]);

  // Reversed on screen only: the views (and so screen readers) keep the logical order.
  const List = sheetPan ? GestureScrollView : ScrollView;
  const order = up ? { flexDirection: "column-reverse" as const } : undefined;
  return (
    <View
      ref={listRef}
      collapsable={false}
      style={{ flexShrink: 1 }}
      onLayout={
        scrolls ? undefined : ({ nativeEvent: { layout } }) => measure("viewport", layout.height)
      }
    >
      {scrolls ? (
        <List
          {...(sheetPan && { requireToFail: sheetPan, disallowInterruption: false })}
          ref={scroll}
          onScroll={
            onAtTopChange
              ? (event) => onAtTopChange(event.nativeEvent.contentOffset.y <= 0)
              : undefined
          }
          scrollEventThrottle={16}
          bounces={false}
          overScrollMode="never"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={order}
          onLayout={({ nativeEvent: { layout } }) => measure("viewport", layout.height)}
          onContentSizeChange={(_, height) => measure("content", height)}
        >
          {children}
        </List>
      ) : (
        // Its full height, however little room the card leaves: what it overflows by shows.
        <View
          style={[{ flexShrink: 0 }, order]}
          onLayout={({ nativeEvent: { layout } }) => measure("content", layout.height)}
        >
          {children}
        </View>
      )}
    </View>
  );
}
