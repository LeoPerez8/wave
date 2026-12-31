import { LiquidPager } from "@/motion/Liquid";
import { memo, useDeferredValue, useEffect, useState, type ReactNode } from "react";
import { View } from "react-native";
import Animated, {
  useAnimatedRef,
  useAnimatedScrollHandler,
  Easing,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { CELL, grid } from "@/catalog/grid";
import { PageDots } from "@/components/PageDots";
import { HeldAnimatedScrollView } from "@/motion/HeldScrollLock";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { useStagedCount } from "@/lib/stagedCount";
import {
  MOTION_MS,
  magicQueueCarouselRestarts,
  pagerMounts,
  type MagicQueueCarouselRow,
} from "@wave/core";

import { HEADING_TARGET_MARGIN } from "./homeOpening";

/** A page of the carousel: what it draws, under a [key] that stays its own. */
export interface CarouselPage {
  readonly key: string;
  readonly content: ReactNode;
}

/**
 * The Magic Queue carousel's pages side by side, one in sight at a time,
 * swiped sideways and snapping page by page. It takes a list, so a page is
 * added by adding an entry. Each page is [width] wide between the screen's
 * margins, which the row bleeds over so a page slides in from the screen's
 * edge. [index] is the page in sight; a swipe reports the page it lands on
 * through [onIndex], and a change of [index] from outside (the indicator's
 * TalkBack adjust) moves the row there with no animation. A page added or
 * removed before the one in sight starts the row over at that page; one after
 * it changes nothing in sight. Pages out of sight are hidden from screen
 * readers. The page in sight mounts in the row's first frame and the others
 * in the frames after, nearest first (Core's `pagerMounts`, #1380), so they
 * are there before a swipe reaches them. The mixes' and playlists' row, which can have any number
 * of pages, keeps only those within `NEAR` of the one in sight mounted. A swipe is followed on the UI
 * thread and calls JS only when the page it is on changes.
 */
export function MagicQueueCarousel({
  pages,
  index,
  onIndex,
  width,
  position,
  liquid,
}: {
  liquid?: "magic" | "mixes" | false;
  pages: readonly CarouselPage[];
  index: number;
  onIndex: (index: number) => void;
  width: number;
  /** Fractional page for an indicator that follows the finger on the UI thread. */
  position?: SharedValue<number>;
}) {
  const pageWidth = width + grid.margin * 2;
  const now: MagicQueueCarouselRow = {
    width: pageWidth,
    pages: pages.map((page) => page.key),
    index,
  };
  // The row starts over at its page when its width changes meaningfully (>= 1 dp) or the pages
  // before that page change (`magicQueueCarouselRestarts`); subpixel layout rounding, a swipe and
  // a page joining after it leave it mounted at its stable width (#2175).
  const [row, setRow] = useState({ shown: now, starts: 0 });
  const restarted = magicQueueCarouselRestarts(row.shown, now);
  const starts = row.starts + (restarted ? 1 : 0);
  const stablePageWidth = restarted ? pageWidth : row.shown.width;
  const nextShown = restarted ? now : { ...now, width: stablePageWidth };
  if (restarted || row.shown.index !== index || row.shown.pages.join("|") !== now.pages.join("|"))
    setRow({ shown: nextShown, starts });
  return (
    <View style={{ marginHorizontal: -grid.margin }}>
      <LiquidPager
        interval={liquid ? stablePageWidth : 0}
        durationMs={liquid === "mixes" ? 540 : 550}
      >
        <CarouselScrollView
          key={starts}
          pages={pages}
          index={index}
          onIndex={onIndex}
          pageWidth={stablePageWidth}
          position={position}
          near={liquid === "mixes" ? NEAR : Infinity}
        />
      </LiquidPager>
    </View>
  );
}

/** How many pages on each side of the one in sight a row of many keeps mounted. */
const NEAR = 2;

function CarouselScrollView({
  pages,
  index,
  onIndex,
  pageWidth,
  position,
  near,
}: {
  pages: readonly CarouselPage[];
  index: number;
  onIndex: (index: number) => void;
  pageWidth: number;
  position: SharedValue<number> | undefined;
  near: number;
}) {
  const row = useAnimatedRef<Animated.ScrollView>();
  // Where the row starts, fixed at mount: Android scrolls to a changed `contentOffset`, which
  // would pull a swipe to the page it is only halfway to.
  const [start] = useState(() => ({ x: index * pageWidth, y: 0 }));
  // The page the row opened on mounts first, then its neighbours, a frame at a time.
  const [first] = useState(index);
  const { order, counts } = pagerMounts({ count: pages.length, index: first });
  const mounted = new Set(order.slice(0, useStagedCount(counts)));
  // A jump draws its page alone; the pages near it join in a render of their own after.
  const around = useDeferredValue(index);
  // The page the row itself last scrolled to: a swipe needs no move back to where it already is.
  const at = useSharedValue(index);
  // A changed page set (e.g. entering selection) can remount at a different offset.
  useEffect(() => {
    position?.set(first);
  }, [position, first]);
  const count = pages.length;
  /** A page chosen from outside: the row jumps there while its indicator eases. */
  const jumping = useSharedValue(false);
  const reduced = useReducedMotion();
  const onScroll = useAnimatedScrollHandler(
    {
      onBeginDrag: () => {
        jumping.set(false);
      },
      onScroll: (event) => {
        const page = event.contentOffset.x / pageWidth;
        if (!jumping.get()) position?.set(page);
        const now = Math.round(page);
        if (now === at.get() || now < 0 || now >= count) return;
        at.set(now);
        scheduleOnRN(onIndex, now);
      },
    },
    [pageWidth, count, onIndex, position],
  );
  useEffect(() => {
    if (at.get() === index) return;
    jumping.set(true);
    position?.set(
      reduced
        ? index
        : withTiming(index, {
            ...timingConfig(motionDuration(MOTION_MS.tabSwitch)),
            easing: Easing.out(Easing.cubic),
          }),
    );
    at.set(index);
    row.current?.scrollTo({ x: index * pageWidth, animated: false });
  }, [at, row, index, pageWidth, position, jumping, reduced]);
  return (
    <HeldAnimatedScrollView
      ref={row}
      horizontal
      scrollEnabled={count > 1}
      pagingEnabled
      showsHorizontalScrollIndicator={false}
      overScrollMode="never"
      scrollEventThrottle={16}
      contentOffset={start}
      // Android can drop the offset of a row not laid out yet: go there once its pages are.
      onContentSizeChange={() => {
        const page = at.get();
        if (page > 0) row.current?.scrollTo({ x: page * pageWidth, animated: false });
      }}
      onScroll={onScroll}
    >
      {pages.map((page, place) => (
        <View
          key={page.key}
          collapsable={false}
          importantForAccessibility={place === index ? "auto" : "no-hide-descendants"}
          style={{ width: pageWidth, paddingHorizontal: grid.margin }}
        >
          {(mounted.has(place) && Math.abs(place - around) <= near) || place === index
            ? page.content
            : null}
        </View>
      ))}
    </HeldAnimatedScrollView>
  );
}

const REST = { tone: "secondary", opacity: 0.72 } as const;
/** The most dots drawn at once: a run around the page in sight. */
const MAX_DOTS = 5;

/**
 * The carousel's page indicator, flush right in its row: a dot per page, the
 * one in sight in the foreground. TalkBack hears it as one adjustable control saying [label] (the
 * page's name and its place), whose adjust moves a page forward or back.
 */
export const CarouselPageDots = memo(function CarouselPageDots({
  count,
  index,
  label,
  inline = false,
  onIndex,
}: {
  count: number;
  index: number;
  label: string;
  /** Fit the 48dp target into a 26dp heading using the space above and below it. */
  inline?: boolean;
  onIndex: (index: number) => void;
}) {
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: 1, max: count, now: index + 1 }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => {
        const next = index + (event.nativeEvent.actionName === "increment" ? 1 : -1);
        if (next >= 0 && next < count) onIndex(next);
      }}
      className="flex-row items-center"
      style={{
        minWidth: CELL * 6,
        justifyContent: "flex-end",
        minHeight: inline ? CELL * 6 : CELL * 5.5,
        marginVertical: inline ? HEADING_TARGET_MARGIN : 0,
      }}
    >
      <PageDots count={count} index={index} max={MAX_DOTS} pill={CELL * 2} rest={REST} />
    </View>
  );
});
