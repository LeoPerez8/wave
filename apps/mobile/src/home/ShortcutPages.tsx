import { layoutDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { useState, type ReactElement, type ReactNode } from "react";
import { View, useWindowDimensions } from "react-native";
import { MOTION_MS } from "@wave/core";
import Animated, {
  Easing,
  withTiming,
  type LayoutAnimationFunction,
} from "react-native-reanimated";
import { CELL, grid } from "@/catalog/grid";
import { CarouselPageDots, MagicQueueCarousel } from "./MagicQueueCarousel";

const PER_PAGE = 6;
type Shortcuts = readonly (ReactElement | null)[];

/** Explicit pairs prevent a fractional Android width from wrapping the second card. */
export function ShortcutGrid({ shortcuts }: { shortcuts: Shortcuts }) {
  return (
    <View style={{ gap: CELL }}>
      {Array.from({ length: Math.ceil(shortcuts.length / 2) }, (_, row) => {
        const pair = shortcuts.slice(row * 2, row * 2 + 2);
        return (
          <View key={row} style={{ flexDirection: "row", gap: CELL }}>
            {pair.map((child) => (
              <View key={child?.key} className="flex-1">
                {child}
              </View>
            ))}
            {pair.length === 1 && <View className="flex-1" />}
          </View>
        );
      })}
    </View>
  );
}

const moveShortcut: LayoutAnimationFunction = (frame) => {
  "worklet";
  const { currentOriginX: x, currentOriginY: y, targetOriginX, targetOriginY } = frame;
  const duration = layoutDuration(MOTION_MS.skipIn);
  if (
    !duration ||
    (x === targetOriginX && y === targetOriginY) ||
    frame.currentGlobalOriginY >= frame.windowHeight ||
    frame.currentGlobalOriginY + frame.currentHeight <= 0 ||
    frame.targetGlobalOriginY >= frame.windowHeight ||
    frame.targetGlobalOriginY + frame.targetHeight <= 0 ||
    frame.currentWidth !== frame.targetWidth
  )
    return { initialValues: {}, animations: {} };
  const timing = { ...timingConfig(duration), easing: Easing.out(Easing.exp) };
  return {
    initialValues: { originX: x, originY: y },
    animations: {
      originX: withTiming(targetOriginX, timing),
      originY: withTiming(targetOriginY, timing),
    },
  };
};

/** Keep one parent across rows. Round down as in the song grid so two cards always fit. */
function RecentGrid({
  shortcuts,
  width,
  visible,
}: {
  shortcuts: Shortcuts;
  width: number;
  visible: boolean;
}) {
  const reduced = useReducedMotion();
  const cardWidth = Math.floor((width - CELL) * 512) / 1024;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: CELL }}>
      {shortcuts.map((child) => (
        <Animated.View
          key={child?.key}
          layout={visible && !reduced ? moveShortcut : undefined}
          style={{ width: cardWidth }}
        >
          {child}
        </Animated.View>
      ))}
    </View>
  );
}

export const shortcutPages = (
  shortcuts: Shortcuts,
  pageWidth: number,
  prefix: string,
  recentPage?: number,
) =>
  Array.from({ length: Math.ceil(shortcuts.length / PER_PAGE) }, (_, place) => ({
    key: prefix + place,
    content: (
      <View style={{ width: pageWidth }}>
        {recentPage === undefined ? (
          <ShortcutGrid shortcuts={shortcuts.slice(place * PER_PAGE, (place + 1) * PER_PAGE)} />
        ) : (
          <RecentGrid
            width={pageWidth}
            visible={place === recentPage}
            shortcuts={shortcuts.slice(place * PER_PAGE, (place + 1) * PER_PAGE)}
          />
        )}
      </View>
    ),
  }));

/** The shelf owns its heading and places the pager beside the title. */
export function ShortcutPages({
  title,
  shortcuts,
  recent = false,
  children,
}: {
  title: string;
  shortcuts: Shortcuts;
  recent?: boolean;
  children: (content: ReactNode, dots?: ReactNode) => ReactNode;
}) {
  const { width } = useWindowDimensions();
  const pageWidth = width - grid.margin * 2;
  const [page, setPage] = useState(0);
  const pages = shortcutPages(shortcuts, pageWidth, "", recent ? page : undefined);
  if (!pages.length) return null;
  const index = Math.min(page, pages.length - 1);
  if (page !== index) setPage(index);
  if (!recent && pages.length === 1) return children(pages[0]!.content);
  return children(
    <MagicQueueCarousel pages={pages} index={index} onIndex={setPage} width={pageWidth} />,
    pages.length > 1 && (
      <CarouselPageDots count={pages.length} index={index} label={title} onIndex={setPage} />
    ),
  );
}
