import { chartAxis, chartBarAt, chartShade } from "@wave/core";
import { useRef } from "react";
import { useWindowDimensions, View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

/** A bar's top corners, tighter once the bars are thin. */
const RADIUS_WIDE = 4;
const RADIUS_THIN = 2;
const THIN_FROM = 20;
/** Room between bars, and a wide bar's limit. */
const GAP = 2;
const BAR_MAX = 24;
/** A caption's line at font scale 1. */
const AXIS_LINE = 16;

export interface ChartBar {
  readonly value: number;
  /** What opening this bar is called for a screen reader ("Open December 25"); absent when it opens nothing. */
  readonly openLabel?: string | undefined;
}

/**
 * Stats' bar chart: bars in the theme's primary colour over a baseline, static. It spans the
 * page between its margins. A tap opens the bar under the finger ([onOpen] gets its index, only
 * of bars with an `openLabel`). A screen reader hears one [summary], and opens each bar by name
 * from the chart's actions; a double tap opens the last one, which it says.
 */
export function BarChart({
  bars,
  axis,
  summary,
  onOpen,
  height = 112,
  strong,
}: {
  bars: readonly ChartBar[];
  /** One label a bar, or fewer, spread from the chart's start to its end (Core's `chartAxis`). */
  axis: readonly string[];
  /** The whole chart in one sentence. */
  summary: string;
  onOpen?: (index: number) => void;
  height?: number;
  /** The one bar at full colour, the others at half; absent, all are full. */
  strong?: number;
}) {
  const window = useWindowDimensions();
  /** Where the finger went down: a browser's press doesn't say where it was. */
  const touched = useRef(0);
  const [accent, background] = useThemeColor(["accent", "background"]);
  const width = window.width - 2 * grid.margin;
  const top = Math.max(0, ...bars.map((bar) => bar.value));
  const radius = bars.length > THIN_FROM ? RADIUS_THIN : RADIUS_WIDE;
  const quiet = chartShade(accent, background, 0.5);
  const labels = chartAxis(axis, bars.length, width, window.fontScale);
  const actions = bars.flatMap(({ openLabel }, index) =>
    openLabel === undefined ? [] : [{ name: `bar-${index}`, label: openLabel, index }],
  );
  const last = actions.at(-1);

  const drawn = (
    <View pointerEvents="none">
      <View className="flex-row items-end border-b border-separator" style={{ height, gap: GAP }}>
        {bars.map(({ value }, index) => (
          <View key={index} className="flex-1 items-center">
            <View
              style={{
                width: "100%",
                maxWidth: BAR_MAX,
                height: top > 0 ? Math.max(2, (value / top) * (height - 1)) : 2,
                backgroundColor: strong === undefined || strong === index ? accent : quiet,
                borderTopLeftRadius: radius,
                borderTopRightRadius: radius,
              }}
            />
          </View>
        ))}
      </View>
      {labels.length > 0 && (
        <View style={{ height: AXIS_LINE * window.fontScale, marginTop: CELL / 2 }}>
          {labels.map(({ text, left, width: box, align }) => (
            <Text
              key={left}
              variant="caption"
              tone="secondary"
              numberOfLines={1}
              style={{ position: "absolute", left, width: box, textAlign: align }}
            >
              {text}
            </Text>
          ))}
        </View>
      )}
    </View>
  );

  if (onOpen === undefined || last === undefined)
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={summary}>
        {drawn}
      </View>
    );
  return (
    <View
      accessible
      accessibilityLabel={summary}
      accessibilityActions={[
        { name: "activate", label: last.label },
        ...actions.map(({ name, label }) => ({ name, label })),
      ]}
      onAccessibilityAction={({ nativeEvent: { actionName } }) => {
        const action =
          actionName === "activate" ? last : actions.find(({ name }) => name === actionName);
        if (action !== undefined) onOpen(action.index);
      }}
    >
      <Press
        accessible={false}
        motion="none"
        onPressIn={({ nativeEvent }) => {
          touched.current = nativeEvent.locationX;
        }}
        onPress={() => {
          const index = chartBarAt(
            bars.map(({ openLabel }) => openLabel !== undefined),
            width,
            touched.current,
          );
          if (index !== null) onOpen(index);
        }}
      >
        {drawn}
      </Press>
    </View>
  );
}
