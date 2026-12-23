import { fullRadius, relatedCarousel, relatedPageAt } from "@wave/core";
import { Fragment, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import {
  useWindowDimensions,
  View,
  type AccessibilityActionEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { BODY_LINE, CELL, grid } from "@/catalog/grid";
import { HeldScrollView } from "@/motion/HeldScrollLock";
import { ClearRowsContext } from "@/catalog/SwipeableRow";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { RowInsetContext } from "@/songs/rowInset";
import { useSongRows, type SongRowsOptions } from "@/songs/useSongRows";

const DOT = 6;
/** The dots' height for TalkBack's focus: the least a heading's line takes, with or without them. */
const DOTS_HEIGHT = CELL * 3;
const HEADING_TOP = CELL * 2.5;

const ADJUST = [{ name: "increment" }, { name: "decrement" }] as const;

/**
 * Related's songs as pages turned sideways: each page is [pageSize] of
 * [options]' songs, in order, as rows without swipe actions (a sideways swipe
 * always turns the page), which have no background of their own
 * (`ClearRowsContext`), so Now Playing's colours show through. The pages sit under
 * [heading] in a scroller that reaches the sides of a screen [screenWidth] wide:
 * with more than one, a sliver of the next shows on the right, the last fills the
 * space between the margins (Core's `relatedCarousel`) and dots beside the
 * heading mark the one in sight.
 *
 * TalkBack walks the songs in order, the pages turning under its focus; the
 * dots read "Page 2 of 3", say so again as the page turns, and turn it
 * themselves with the volume keys or a swipe up or down.
 */
export function RelatedCarousel<T>({
  pageSize,
  screenWidth,
  heading,
  ...options
}: Omit<SongRowsOptions<T>, "onSongSwipe" | "onSongRemove"> & {
  pageSize: number;
  screenWidth: number;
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
  const { gap, pages: places } = useMemo(
    () => relatedCarousel(pages.length, screenWidth, grid.margin),
    [pages.length, screenWidth],
  );
  // Each page's own rest: an interval is rounded down to a pixel, and would drift page by page.
  const rests = useMemo(() => places.map((place) => place.offset), [places]);
  const [page, setPage] = useState(0);
  const scroll = useRef<ScrollViewInstance>(null);
  const scrolled = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) =>
      setPage(relatedPageAt(places, event.nativeEvent.contentOffset.x)),
    [places],
  );
  const adjust = useCallback(
    (event: AccessibilityActionEvent) => {
      const next = places[page + (event.nativeEvent.actionName === "increment" ? 1 : -1)];
      if (next !== undefined) scroll.current?.scrollTo({ x: next.offset, animated: !still });
    },
    [page, places, still],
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
            style={{ height: DOTS_HEIGHT, gap: DOT }}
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
        snapToOffsets={rests}
        decelerationRate="fast"
        disableIntervalMomentum
        onScroll={scrolled}
        scrollEventThrottle={16}
        style={{ marginHorizontal: -grid.margin, flexGrow: 0 }}
        contentContainerStyle={{ paddingHorizontal: grid.margin, gap }}
      >
        {pages.map((songs, index) => (
          <View key={index} style={{ width: places[index]!.width }}>
            {/* Every page but the last is short of the margins, showing the next one's edge. */}
            <RowInsetContext value={screenWidth - grid.margin * 2 - places[index]!.width}>
              {songs.map((song, row) => {
                const at = index * pageSize + row;
                return <Fragment key={keyExtractor(song, at)}>{render(song, at)}</Fragment>;
              })}
            </RowInsetContext>
          </View>
        ))}
      </HeldScrollView>
    </ClearRowsContext>
  );
}

/** A Related heading's height at [fontScale], for what is left for the songs under it. */
export const relatedHeadingHeight = (fontScale: number): number =>
  HEADING_TOP + Math.max(DOTS_HEIGHT, Math.ceil(BODY_LINE * fontScale)) + CELL;

/** A Related section's heading, with [children] (the pages' dots) at its right. */
export function RelatedHeading({ label, children }: { label: string; children?: ReactNode }) {
  const { fontScale } = useWindowDimensions();
  return (
    <View
      className="flex-row items-center justify-between"
      style={{
        height: relatedHeadingHeight(fontScale),
        paddingTop: HEADING_TOP,
        paddingBottom: CELL,
      }}
    >
      <Text variant="body" weight={500} numberOfLines={1} accessibilityRole="header">
        {label}
      </Text>
      {children}
    </View>
  );
}
