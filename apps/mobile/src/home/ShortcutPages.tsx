import { easeOutExpo } from "@/motion/easeOutExpo";
import { layoutDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { useState, type ReactElement, type ReactNode } from "react";
import { View, useWindowDimensions } from "react-native";
import { MOTION_MS } from "@wave/core";
import Animated, {
  LayoutAnimationConfig,
  withTiming,
  type LayoutAnimationFunction,
} from "react-native-reanimated";
import { CELL, grid } from "@/catalog/grid";
import { CarouselPageDots, MagicQueueCarousel } from "./MagicQueueCarousel";

export const PER_PAGE = 6;
type Shortcuts = readonly (ReactElement | null)[];

/** Explicit pairs prevent a fractional Android width from wrapping the second card. */
export function ShortcutGrid({
  shortcuts,
  compact = false,
}: {
  shortcuts: Shortcuts;
  compact?: boolean;
}) {
  const gap = compact ? 6 : CELL;
  return (
    <View style={{ gap }}>
      {Array.from({ length: Math.ceil(shortcuts.length / 2) }, (_, row) => {
        const pair = shortcuts.slice(row * 2, row * 2 + 2);
        return (
          <View key={row} style={{ flexDirection: "row", gap }}>
            {pair.map((child) => (
              <View key={child?.key} className={compact ? "flex-1 justify-center" : "flex-1"}>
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
  const timing = { ...timingConfig(duration), easing: easeOutExpo };
  return {
    initialValues: { originX: x, originY: y },
    animations: {
      originX: withTiming(targetOriginX, timing),
      originY: withTiming(targetOriginY, timing),
    },
  };
};

/** Keep one parent across rows. Round down as in the song grid so two cards always fit. */
function MovingGrid({
  shortcuts,
  width,
  compact,
  visible,
}: {
  shortcuts: Shortcuts;
  width: number;
  compact: boolean;
  visible: boolean;
}) {
  const reduced = useReducedMotion();
  const gap = compact ? 6 : CELL;
  const cardWidth = Math.floor((width - gap) * 512) / 1024;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap }}>
      <LayoutAnimationConfig skipEntering>
        {shortcuts.map((child) => (
          <Animated.View
            key={child?.key}
            layout={visible && !reduced ? moveShortcut : undefined}
            entering={visible && !reduced ? enterContent : undefined}
            exiting={visible && !reduced ? leaveContent : undefined}
            style={{ width: cardWidth, justifyContent: "center" }}
          >
            {child}
          </Animated.View>
        ))}
      </LayoutAnimationConfig>
    </View>
  );
}

export const shortcutPages = (
  shortcuts: Shortcuts,
  pageWidth: number,
  prefix: string,
  compact = false,
  /** The page in sight, of a list whose cards move as their order changes. */
  movingPage?: number,
) =>
  Array.from({ length: Math.ceil(shortcuts.length / PER_PAGE) }, (_, place) => ({
    key: prefix + place,
    content: (
      <View style={{ width: pageWidth }}>
        {movingPage === undefined ? (
          <ShortcutGrid
            compact={compact}
            shortcuts={shortcuts.slice(place * PER_PAGE, (place + 1) * PER_PAGE)}
          />
        ) : (
          <MovingGrid
            compact={compact}
            width={pageWidth}
            visible={place === movingPage}
            shortcuts={shortcuts.slice(place * PER_PAGE, (place + 1) * PER_PAGE)}
          />
        )}
      </View>
    ),
  }));

/** The shelf owns its heading and places the pager at its right end. */
export function ShortcutPages({
  title,
  shortcuts,
  compact = false,
  recent = false,
  moves = recent,
  children,
}: {
  title: string;
  shortcuts: Shortcuts;
  compact?: boolean;
  recent?: boolean;
  /** Its cards slide to their places as their order changes. */
  moves?: boolean;
  children: (content: ReactNode, dots?: ReactNode) => ReactNode;
}) {
  const { width } = useWindowDimensions();
  const pageWidth = width - grid.margin * 2;
  const [page, setPage] = useState(0);
  const pages = shortcutPages(shortcuts, pageWidth, "", compact, moves ? page : undefined);
  if (!pages.length) return null;
  const index = Math.min(page, pages.length - 1);
  if (page !== index) setPage(index);
  if (!recent && pages.length === 1) return children(pages[0]!.content);
  return children(
    <MagicQueueCarousel
      liquid={!recent && "mixes"}
      pages={pages}
      index={index}
      onIndex={setPage}
      width={pageWidth}
    />,
    pages.length > 1 && (
      <CarouselPageDots inline count={pages.length} index={index} label={title} onIndex={setPage} />
    ),
  );
}
