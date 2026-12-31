import { MOTION_MS, type OverlayRect } from "@wave/core";
import { use, useCallback, useLayoutEffect, useRef } from "react";
import { Dimensions, type ScrollView } from "react-native";
import {
  Easing,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { easeOutExpo } from "@/motion/easeOutExpo";
import { CELL } from "@/catalog/grid";
import { chromeReach } from "@/chrome/chromeReach";
import { measureRectNow } from "@/motion/measureRect";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";

import { CARD_SHARE, hourCardScroll, hourRoomAt } from "./hourCardPath";
import { StatsScrollContext } from "./StatsScroll";

/**
 * Scrolls the page with an hour's card as its room opens, or as another hour's songs change its
 * [height], so the card ends in view over the chrome (#3358). A finger on the page stops it. With
 * Remove animations the page is there at once: the room tells of its new height by `onLayout`.
 */
export function useHourCardInView({
  open,
  cell,
  height,
  slot,
  square,
}: {
  open: boolean;
  cell: number;
  height: number;
  /** Where the card's room begins, in the window. */
  slot: () => OverlayRect | undefined;
  /** Where its square is, in the window. */
  square: () => OverlayRect | undefined;
}): () => void {
  const reduced = useReducedMotion();
  const page = use(StatsScrollContext);
  const none = useAnimatedRef<ScrollView>();
  const list = page?.scrollRef ?? none;
  const held = page?.held;
  const way = useSharedValue(0);
  const move = useSharedValue({ from: 0, by: 0, opening: false });
  const wasOpen = useRef(false);
  const landing = useRef<number | null>(null);

  useLayoutEffect(() => {
    const opening = !wasOpen.current;
    wasOpen.current = open;
    landing.current = null;
    if (page === null) return;
    const room = open ? slot() : undefined;
    const view = room && measureRectNow(page.scrollRef.current);
    const by =
      room === undefined || view === undefined
        ? 0
        : hourCardScroll(
            { bottom: room.top + height, row: (square() ?? room).top },
            {
              ceiling: view.top + CELL,
              floor: Dimensions.get("window").height - chromeReach.get() - CELL * 1.5,
            },
          );
    const from = page.scroll.get();
    move.set({ from, by, opening });
    if (by === 0) return;
    if (reduced) {
      landing.current = from + by;
      page.scrollRef.current?.scrollTo({ y: from + by, animated: false });
      return;
    }
    page.held.set(false);
    way.set(0);
    way.set(
      withTiming(1, {
        ...timingConfig(
          motionDuration(opening ? MOTION_MS.hourToCard * CARD_SHARE : MOTION_MS.skipIn),
        ),
        easing: Easing.linear,
      }),
    );
  }, [open, cell, height, slot, square, page, reduced, move, way]);

  useAnimatedReaction(
    () => way.get(),
    (at, before) => {
      const { from, by, opening } = move.get();
      if (by === 0 || at === before || held === undefined || held.get()) return;
      // The room's own curve in each case, so card and page are one movement. It goes on once the
      // room is whole: a page not yet as tall as its card cuts a scroll short, and the next has it.
      const share = opening ? hourRoomAt(at) : easeOutExpo(at);
      scrollTo(list, 0, from + by * share, false);
    },
  );

  return useCallback(() => {
    if (landing.current === null) return;
    page?.scrollRef.current?.scrollTo({ y: landing.current, animated: false });
    landing.current = null;
  }, [page]);
}
