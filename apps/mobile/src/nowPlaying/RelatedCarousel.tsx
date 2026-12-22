import { fullRadius } from "@wave/core";
import { Fragment, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import {
  View,
  type AccessibilityActionEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { CELL, grid } from "@/catalog/grid";
import { HeldScrollView } from "@/motion/HeldScrollLock";
import { ClearRowsContext } from "@/catalog/SwipeableRow";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { useSongRows, type SongRowsOptions } from "@/songs/useSongRows";

/** How much of the next page shows at the right edge, past the gap between pages. */
const PEEK = CELL * 1.5;
/** The margin's width, so nothing of the page before shows beside the one in sight. */
const GAP = grid.margin;
const DOT = 6;

const ADJUST = [{ name: "increment" }, { name: "decrement" }] as const;

/**
 * Related's songs as pages turned sideways: each page is [pageSize] of
 * [options]' songs, in order, as rows without swipe actions (a sideways swipe
 * always turns the page), which have no background of their own
 * (`ClearRowsContext`), so Now Playing's colours show through. With more than one
 * page the next one's edge shows on the right and dots under the pages mark
 * the one in sight. [width] is the space between the screen's side margins.
 *
 * TalkBack walks the songs in order, the pages turning under its focus; the
 * dots read "Page 2 of 3", say so again as the page turns, and turn it
 * themselves with the volume keys or a swipe up or down.
 */
export function RelatedCarousel<T>({
  pageSize,
  width,
  heading,
  ...options
}: Omit<SongRowsOptions<T>, "onSongSwipe" | "onSongRemove"> & {
  pageSize: number;
  width: number;
  heading: string;
}) {
  const { strings } = useLocalisation();
  const still = useReducedMotion();
  const { render } = useSongRows(options);
  const { data, keyExtractor } = options;
  const pages = useMemo(
    () =>
      Array.from({ length: pageSize > 0 ? Math.ceil(data.length / pageSize) : 0 }, (_, page) =>
        data.slice(page * pageSize, (page + 1) * pageSize),
      ),
    [data, pageSize],
  );
  const many = pages.length > 1;
  // The next page starts past the gap; its sliver takes the rest of the screen's side margin.
  const pageWidth = many ? width + grid.margin - GAP - PEEK : width;
  const interval = pageWidth + GAP;
  const [page, setPage] = useState(0);
  const scroll = useRef<ScrollViewInstance>(null);
  const last = pages.length - 1;
  const scrolled = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) =>
      setPage(
        Math.min(last, Math.max(0, Math.round(event.nativeEvent.contentOffset.x / interval))),
      ),
    [interval, last],
  );
  const adjust = useCallback(
    (event: AccessibilityActionEvent) => {
      const next = page + (event.nativeEvent.actionName === "increment" ? 1 : -1);
      if (next < 0 || next > last) return;
      scroll.current?.scrollTo({ x: next * interval, animated: !still });
    },
    [page, last, interval, still],
  );
  return (
    <ClearRowsContext value>
      <RelatedHeading label={heading}>
        {many && (
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={strings.playbackText.pageValueOfValue(page + 1, pages.length)}
            accessibilityLiveRegion="polite"
            accessibilityActions={ADJUST}
            onAccessibilityAction={adjust}
            className="flex-row items-center"
            style={{ height: CELL * 3, gap: DOT }}
          >
            {pages.map((_, index) => (
              <View
                key={index}
                className="bg-foreground"
                style={{
                  width: index === page ? DOT * 3 : DOT,
                  height: DOT,
                  borderRadius: fullRadius(DOT),
                  opacity: index === page ? 1 : 0.4,
                }}
              />
            ))}
          </View>
        )}
      </RelatedHeading>
      <HeldScrollView
        ref={scroll}
        horizontal
        scrollEnabled={many}
        showsHorizontalScrollIndicator={false}
        snapToInterval={interval}
        snapToAlignment="start"
        decelerationRate="fast"
        disableIntervalMomentum
        onScroll={scrolled}
        scrollEventThrottle={16}
        style={{ marginHorizontal: -grid.margin, flexGrow: 0 }}
        contentContainerStyle={{
          paddingLeft: grid.margin,
          paddingRight: grid.margin,
          gap: GAP,
        }}
      >
        {pages.map((songs, index) => (
          <View key={index} style={{ width: index === last ? width : pageWidth }}>
            {songs.map((song, row) => {
              const at = index * pageSize + row;
              return <Fragment key={keyExtractor(song, at)}>{render(song, at)}</Fragment>;
            })}
          </View>
        ))}
      </HeldScrollView>
    </ClearRowsContext>
  );
}

/** A Related section's heading, with the pages' dots at its right. */
export function RelatedHeading({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <View
      className="flex-row items-center justify-between"
      style={{ paddingTop: CELL * 2.5, paddingBottom: CELL }}
    >
      <Text variant="body" weight={500} accessibilityRole="header">
        {label}
      </Text>
      {children}
    </View>
  );
}
