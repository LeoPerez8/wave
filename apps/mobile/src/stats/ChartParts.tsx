import { chartAxis, RADIUS } from "@wave/core";
import type { ComponentRef } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useReducedMotion } from "@/motion/motionDuration";
import { MotionSwap } from "@/motion/MotionSwap";
import { visibleCellTransition } from "@/motion/visibleCellTransition";
import { useThemeColor } from "@/theme/useThemeColor";

/** A caption's line at font scale 1. */
const AXIS_LINE = 16;
const ALIGNED = { left: "flex-start", center: "center", right: "flex-end" } as const;
/** A legend's mark. */
const MARK = 10;

/** The label under each bar, by the bar's index: only those centred under their own. */
export type BarLabels = Map<number, ComponentRef<typeof View> | null>;

/** The labels under a chart of [bars] columns, [width] dp wide, thinned out where they'd touch. */
export function ChartAxis({
  labels,
  bars,
  width,
  views,
  hidden,
}: {
  labels: readonly string[];
  bars: number;
  width: number;
  /** Filled with each label's view, of a chart with one a bar. */
  views?: BarLabels | undefined;
  /** The bar whose label is away. */
  hidden?: number | undefined;
}) {
  const { fontScale } = useWindowDimensions();
  const placed = chartAxis(labels, bars, width, fontScale);
  if (placed.length === 0) return null;
  return (
    <View style={{ height: AXIS_LINE * fontScale, marginTop: CELL / 2 }}>
      {placed.map(({ text, left, width: box, align }) => {
        const bar = Math.floor(((left + box / 2) / width) * bars);
        return (
          <View
            key={left}
            style={{ position: "absolute", left, width: box, alignItems: ALIGNED[align] }}
          >
            <View
              ref={(view) => {
                if (align === "center") views?.set(bar, view);
              }}
              collapsable={views === undefined}
              style={{ opacity: align === "center" && bar === hidden ? 0 : 1 }}
            >
              <Text variant="caption" tone="secondary" numberOfLines={1}>
                {text}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** What a chart's shade stands for. */
export function LegendItem({ label, colour }: { label: string; colour: string }) {
  return (
    <View className="flex-row items-center" style={{ gap: 6 }}>
      <View
        style={{ width: MARK, height: MARK, borderRadius: RADIUS.badge, backgroundColor: colour }}
      />
      <Text variant="footnote" tone="secondary">
        {label}
      </Text>
    </View>
  );
}

/** A named share over its bar, filled to [size] (0 to 1), and a quiet [value] at the line's end. */
export function ShareRow({
  label,
  value,
  size,
}: {
  label: string;
  value?: string | undefined;
  size: number;
}) {
  return (
    <View style={{ gap: 6 }}>
      <View className="flex-row justify-between" style={{ gap: CELL }}>
        <Text variant="body" className="flex-1">
          {label}
        </Text>
        <MotionSwap swapKey={value} align="end">
          {value !== undefined && (
            <Text variant="footnote" tone="secondary" tabular>
              {value}
            </Text>
          )}
        </MotionSwap>
      </View>
      <ShareBar size={size} />
    </View>
  );
}

/** A bar filled to [size] (0 to 1), growing or shrinking to a new one. */
export function ShareBar({ size }: { size: number }) {
  const reduced = useReducedMotion();
  const [accent, fill] = useThemeColor(["accent", "fill"]);
  return (
    <View style={{ height: CELL, borderRadius: RADIUS.row, backgroundColor: fill }}>
      <Animated.View
        layout={reduced ? undefined : visibleCellTransition}
        style={{
          height: CELL,
          borderRadius: RADIUS.row,
          width: `${size * 100}%`,
          backgroundColor: accent,
        }}
      />
    </View>
  );
}
