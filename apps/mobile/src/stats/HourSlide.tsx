import { RADIUS, type HabitHourCell } from "@wave/core";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from "react";
import { useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { CELL } from "@/catalog/grid";
import { useOverlayHeaderHeight } from "@/components/ScreenHeader";
import { Text } from "@/components/Text";
import { measureRectNow } from "@/motion/measureRect";
import { useReducedMotion } from "@/motion/motionDuration";
import { enterContent, leaveContent } from "@/motion/MotionSlot";

import { CellRing, ROWS, squareRect } from "./CellGrid";
import { hourLabelPlace, slidSquare } from "./hourLabelPlace";

/** How long the finger rests before the label shows: a tap is shorter, and a scroll moves first. */
export const HOLD_MS = 220;

/** The label of one square, over the finger. It moves to the next square's place at once. */
function HourLabel({
  cell,
  index,
  count,
  radius,
}: {
  cell: HabitHourCell;
  index: number;
  count: number;
  radius: number;
}) {
  const reduced = useReducedMotion();
  const window = useWindowDimensions();
  const header = useOverlayHeaderHeight();
  const map = useRef<ComponentRef<typeof View>>(null);
  const label = useRef<ComponentRef<typeof View>>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  // Before it's painted: its size follows its words, and its place its size.
  useLayoutEffect(() => {
    const at = measureRectNow(map.current);
    const size = measureRectNow(label.current);
    if (at === undefined || size === undefined) return;
    const next = hourLabelPlace(
      squareRect(index, count, at),
      { width: size.right - size.left, height: size.bottom - size.top },
      {
        left: CELL * 2,
        top: header,
        right: window.width - CELL * 2,
        bottom: window.height,
      },
    );
    setPlace({ left: next.left - at.left, top: next.top - at.top });
  }, [index, count, cell, header, window.width, window.height]);
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      entering={reduced ? undefined : enterContent}
      exiting={reduced ? undefined : leaveContent}
      className="absolute inset-0"
    >
      <View ref={map} collapsable={false} className="absolute inset-0" />
      <CellRing index={index} count={count} radius={radius} />
      <View
        ref={label}
        collapsable={false}
        className="absolute left-0 top-0 border border-separator bg-surface"
        style={[
          {
            paddingHorizontal: CELL * 1.75,
            paddingVertical: CELL,
            borderRadius: RADIUS.recap,
          },
          // Moved, not laid out there: its words keep the map's whole width at either side.
          place === null
            ? { opacity: 0 }
            : { transform: [{ translateX: place.left }, { translateY: place.top }] },
        ]}
      >
        <Text variant="footnote" weight={500} numberOfLines={1}>
          {cell.when}
        </Text>
        <Text variant="footnote" tone="secondary" numberOfLines={1}>
          {cell.heard}
        </Text>
      </View>
    </Animated.View>
  );
}

/**
 * The hour map's hold: a finger that rests on it and then slides carries a label from square to
 * square (#3344). Moving before that scrolls the page, and a shorter touch is the grid's own tap.
 */
export function HourSlide({
  cells,
  radius,
  children,
}: {
  cells: readonly HabitHourCell[];
  radius: number;
  /** The grid. */
  children: ReactNode;
}) {
  const [index, setIndex] = useState<number | null>(null);
  const size = useSharedValue({ width: 0, height: 0 });
  const at = useSharedValue<number | null>(null);
  const count = cells.length;
  const gesture = usePanGesture(
    useMemo(() => {
      const follow = ({ x, y }: { x: number; y: number }) => {
        "worklet";
        const { width, height } = size.get();
        const next = slidSquare(x, y, width, height, count / ROWS, ROWS);
        if (next === at.get()) return;
        at.set(next);
        scheduleOnRN(setIndex, next);
      };
      return {
        activateAfterLongPress: HOLD_MS,
        cancelsJSResponder: true,
        onActivate: follow,
        onUpdate: follow,
        onFinalize: () => {
          "worklet";
          if (at.get() === null) return;
          at.set(null);
          scheduleOnRN(setIndex, null);
        },
      };
    }, [count, size, at]),
  );
  const cell = index === null ? undefined : cells[index];
  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        onLayout={({ nativeEvent }) => {
          const { width, height } = nativeEvent.layout;
          size.set({ width, height });
        }}
      >
        {children}
        {cell !== undefined && index !== null && (
          <HourLabel cell={cell} index={index} count={count} radius={radius} />
        )}
      </View>
    </GestureDetector>
  );
}
