import {
  chartCellAt,
  chartCellRect,
  chartShade,
  type HabitCell,
  type OverlayRect,
} from "@wave/core";
import { useRef, useState, type ComponentRef } from "react";
import { View, type AccessibilityActionEvent, type LayoutChangeEvent } from "react-native";

import { measureRectNow } from "@/motion/measureRect";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

const GAP = 2;
/** The square inside its ring. */
const RINGED_RADIUS = 1;
/** Seven days down each column. */
const ROWS = 7;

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
  /** [place] reads where that square is in the window now, for what opens from it. */
  onPress: (index: number, place: () => OverlayRect | undefined) => void;
}) {
  const [accent, background] = useThemeColor(["accent", "background"]);
  const size = useRef({ width: 0, height: 0 });
  /** Where the finger went down: a browser's press doesn't say where it was. */
  const touched = useRef({ x: 0, y: 0 });
  const [reading, setReading] = useState<number | null>(null);
  const read = reading ?? start;
  const openable = cells.map((cell) => cell !== null && opens(cell));
  const columns = Array.from({ length: cells.length / ROWS }, (_, column) =>
    cells.slice(column * ROWS, (column + 1) * ROWS),
  );
  const grid = useRef<ComponentRef<typeof View>>(null);
  const press = (index: number) =>
    onPress(index, () => {
      const at = measureRectNow(grid.current);
      if (at === undefined) return undefined;
      const [width, height] = [at.right - at.left, at.bottom - at.top];
      const cell = chartCellRect(index, cells.length, ROWS, width, height, GAP);
      return {
        left: at.left + cell.left,
        top: at.top + cell.top,
        right: at.left + cell.right,
        bottom: at.top + cell.bottom,
      };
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
          touched.current = { x: nativeEvent.locationX, y: nativeEvent.locationY };
        }}
        onPress={() => {
          const { width, height } = size.current;
          const { x, y } = touched.current;
          const index = chartCellAt(openable, ROWS, width, height, x, y);
          if (index !== null) press(index);
        }}
      >
        <View pointerEvents="none" className="flex-row" style={{ gap: GAP }}>
          {columns.map((column, at) => (
            <View key={at} className="flex-1" style={{ gap: GAP }}>
              {column.map((cell, row) => (
                <View
                  key={row}
                  className={selected === at * ROWS + row ? "border-2 border-foreground" : ""}
                  style={[
                    cellHeight === undefined ? { aspectRatio: 1 } : { height: cellHeight },
                    { borderRadius: radius },
                    // The ring stands clear of the square, which may be as bright.
                    selected === at * ROWS + row && { padding: 1 },
                  ]}
                >
                  {cell !== null && (
                    <View
                      className="flex-1"
                      style={{
                        borderRadius: selected === at * ROWS + row ? RINGED_RADIUS : radius,
                        backgroundColor: chartShade(accent, background, cell.shade),
                      }}
                    />
                  )}
                </View>
              ))}
            </View>
          ))}
        </View>
      </Press>
    </View>
  );
}
