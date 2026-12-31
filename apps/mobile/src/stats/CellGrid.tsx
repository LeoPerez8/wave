import {
  chartCellAt,
  chartCellRect,
  chartShade,
  MOTION_MS,
  type HabitCell,
  type OverlayRect,
} from "@wave/core";
import { memo, useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import {
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
} from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

import { measureRectNow } from "@/motion/measureRect";
import { useReducedMotion } from "@/motion/motionDuration";
import { enterContent } from "@/motion/MotionSlot";
import { useGlide } from "@/motion/useGlide";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

const GAP = 2;
/** The square inside its ring. */
const RINGED_RADIUS = 1;
/** Seven days down each column. */
export const ROWS = 7;

/** Where square [index] of [count] is, in the window, with its grid at [at]. */
export const squareRect = (index: number, count: number, at: OverlayRect): OverlayRect => {
  const cell = chartCellRect(index, count, ROWS, at.right - at.left, at.bottom - at.top, GAP);
  return {
    left: at.left + cell.left,
    top: at.top + cell.top,
    right: at.left + cell.right,
    bottom: at.top + cell.bottom,
  };
};

type Size = { width: number; height: number };

/** The ring round the square tapped or slid over, sliding to the next one from where it is. */
export function CellRing({
  index,
  count,
  radius,
}: {
  index: number;
  count: number;
  radius: number;
}) {
  const [grid, setGrid] = useState<Size | null>(null);
  const room = useRef<ComponentRef<typeof View>>(null);
  // Before it's painted, so the ring answers the tap in its first frame.
  useLayoutEffect(() => {
    const at = measureRectNow(room.current);
    if (at) setGrid({ width: at.right - at.left, height: at.bottom - at.top });
  }, []);
  return (
    <View
      ref={room}
      collapsable={false}
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={({ nativeEvent }) => setGrid(nativeEvent.layout)}
    >
      {grid !== null && (
        <SlidingRing
          at={chartCellRect(index, count, ROWS, grid.width, grid.height, GAP)}
          radius={radius}
        />
      )}
    </View>
  );
}

function SlidingRing({ at, radius }: { at: OverlayRect; radius: number }) {
  const reduced = useReducedMotion();
  const x = useGlide(at.left, MOTION_MS.tabSwitch);
  const y = useGlide(at.top, MOTION_MS.tabSwitch);
  const place = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }],
  }));
  return (
    <Animated.View
      entering={reduced ? undefined : enterContent}
      className="absolute border-2 border-foreground"
      style={[
        { width: at.right - at.left, height: at.bottom - at.top, borderRadius: radius },
        place,
      ]}
    >
      {/* The ring stands clear of the square, which may be as bright. */}
      <View className="flex-1 border border-background" style={{ borderRadius: RINGED_RADIUS }} />
    </Animated.View>
  );
}

/** The squares themselves, which a tap doesn't draw again. */
const Squares = memo(function Squares({
  cells,
  cellHeight,
  radius,
}: {
  cells: readonly (HabitCell | null)[];
  cellHeight: number | undefined;
  radius: number;
}) {
  const [accent, background] = useThemeColor(["accent", "background"]);
  const columns = Array.from({ length: cells.length / ROWS }, (_, column) =>
    cells.slice(column * ROWS, (column + 1) * ROWS),
  );
  return (
    <View pointerEvents="none" className="flex-row" style={{ gap: GAP }}>
      {columns.map((column, at) => (
        <View key={at} className="flex-1" style={{ gap: GAP }}>
          {column.map((cell, row) => (
            <View
              key={row}
              style={cellHeight === undefined ? { aspectRatio: 1 } : { height: cellHeight }}
            >
              {cell !== null && (
                <View
                  className="flex-1"
                  style={{
                    borderRadius: radius,
                    backgroundColor: chartShade(accent, background, cell.shade),
                  }}
                />
              )}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
});

/**
 * A static grid of squares in shades of the theme's primary colour, down each column from Monday:
 * Habits' map of hours and calendar. A tap gives [onPress] the square under the finger, or the
 * nearest that [opens]. A screen reader hears one [summary], then moves from square to square as
 * on a slider, each by name, and a double tap opens it.
 */
export function CellGrid({
  cells,
  opens,
  summary,
  cellHeight,
  radius,
  selected = null,
  start,
  tapWithin = Infinity,
  onPress,
}: {
  cells: readonly (HabitCell | null)[];
  opens: (cell: HabitCell) => boolean;
  summary: string;
  /** Absent, the cells are square. */
  cellHeight?: number;
  radius: number;
  /** The square drawn with a ring. */
  selected?: number | null;
  /** The square a screen reader begins at. */
  start: number;
  /** How long a touch may last and still be a tap, in ms: a longer one is a hold's. */
  tapWithin?: number;
  /** [place] reads where that square is in the window now, for what opens from it. */
  onPress: (index: number, place: () => OverlayRect | undefined) => void;
}) {
  const size = useRef({ width: 0, height: 0 });
  /** Where the finger went down: a browser's press doesn't say where it was. */
  const touched = useRef({ x: 0, y: 0, at: 0 });
  const [reading, setReading] = useState<number | null>(null);
  const read = reading ?? start;
  const openable = cells.map((cell) => cell !== null && opens(cell));
  const grid = useRef<ComponentRef<typeof View>>(null);
  const press = (index: number) =>
    onPress(index, () => {
      const at = measureRectNow(grid.current);
      return at && squareRect(index, cells.length, at);
    });
  const onAccessibilityAction = ({ nativeEvent: { actionName } }: AccessibilityActionEvent) => {
    if (actionName === "activate") {
      if (openable[read]) press(read);
      return;
    }
    const next =
      actionName === "increment"
        ? openable.indexOf(true, read + 1)
        : read <= 0
          ? -1
          : openable.lastIndexOf(true, read - 1);
    if (next >= 0) setReading(next);
  };
  return (
    <View
      ref={grid}
      collapsable={false}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={summary}
      accessibilityValue={{ text: cells[read]?.said ?? "" }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }, { name: "activate" }]}
      onAccessibilityAction={onAccessibilityAction}
      onLayout={({ nativeEvent }: LayoutChangeEvent) => {
        size.current = nativeEvent.layout;
      }}
    >
      <Press
        accessible={false}
        motion="none"
        onPressIn={({ nativeEvent }) => {
          touched.current = {
            x: nativeEvent.locationX,
            y: nativeEvent.locationY,
            at: Date.now(),
          };
        }}
        onPress={() => {
          const { width, height } = size.current;
          const { x, y, at } = touched.current;
          if (Date.now() - at > tapWithin) return;
          const index = chartCellAt(openable, ROWS, width, height, x, y);
          if (index !== null) press(index);
        }}
      >
        <Squares cells={cells} cellHeight={cellHeight} radius={radius} />
        {selected !== null && <CellRing index={selected} count={cells.length} radius={radius} />}
      </Press>
    </View>
  );
}
