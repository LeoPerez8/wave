import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { chartBarAt, chartShade, MOTION_MS, type OverlayRect, type StatsPeriod } from "@wave/core";
import Animated, {
  LayoutAnimationConfig,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { enterContent, leaveContent, MotionSlot } from "@/motion/MotionSlot";
import { useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import { useWindowDimensions, View } from "react-native";

import { grid } from "@/catalog/grid";
import { measureRectNow } from "@/motion/measureRect";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

import { chartActions } from "./chartActions";
import { ChartAxis, type BarLabels } from "./ChartParts";

/** A bar's top corners, tighter once the bars are thin. */
export const RADIUS_WIDE = 4;
const RADIUS_THIN = 2;
const THIN_FROM = 20;
/** Room between bars, and a wide bar's limit. */
const GAP = 2;
const BAR_MAX = 24;
/** The line under the bars, inside the chart's height. */
const BASELINE = 1;

export interface ChartBar {
  readonly value: number;
  /** What opening this bar is called for a screen reader ("Open December 25"); absent when it opens nothing. */
  readonly openLabel?: string | undefined;
}

/** A bar as it is opened: where it and its label are in the window now, and its colour. */
export interface OpenedBar {
  readonly place: () => OverlayRect | undefined;
  readonly label: () => OverlayRect | undefined;
  readonly colour: string;
}

/** Days shared by two periods keep their place from the right. Move and resize
 * together from the current frame. Each endpoint uses its chart's one scale. */
function ListeningBar({
  period,
  left,
  width,
  height,
  color,
  radius,
}: {
  period: StatsPeriod;
  left: number;
  width: number;
  height: number;
  color: string;
  radius: number;
}) {
  const reduced = useReducedMotion();
  const previous = useRef(period);
  const bounds = useSharedValue({ left, width, height });
  const style = useAnimatedStyle(() => bounds.get());
  useLayoutEffect(() => {
    const next = { left, width, height };
    bounds.set(
      previous.current === period || reduced
        ? next
        : withTiming(next, timingConfig(motionDuration(MOTION_MS.tabSwitch))),
    );
    previous.current = period;
  }, [bounds, period, left, width, height, reduced]);
  return (
    <Animated.View
      entering={reduced ? undefined : enterContent}
      exiting={reduced ? undefined : leaveContent}
      style={[
        {
          position: "absolute",
          bottom: 0,
          backgroundColor: color,
          borderTopLeftRadius: radius,
          borderTopRightRadius: radius,
        },
        style,
      ]}
    />
  );
}

/**
 * Stats' bar chart: bars in the theme's primary colour over a baseline. It spans the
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
  period,
  away,
}: {
  bars: readonly ChartBar[];
  /** One label a bar, or fewer, spread from the chart's start to its end (Core's `chartAxis`). */
  axis: readonly string[];
  /** The whole chart in one sentence. */
  summary: string;
  onOpen?: (index: number, bar: OpenedBar) => void;
  height?: number;
  /** The one bar at full colour, the others at half; absent, all are full. */
  strong?: number;
  /** Only listening periods change in place. */
  period?: StatsPeriod;
  /** A bar that has left the chart, and whether its label went too. */
  away?: { readonly index: number; readonly bar: boolean; readonly label: boolean };
}) {
  const window = useWindowDimensions();
  /** Where the finger went down: a browser's press doesn't say where it was. */
  const touched = useRef(0);
  const [accent, background] = useThemeColor(["accent", "background"]);
  const width = window.width - 2 * grid.margin;
  const top = Math.max(0, ...bars.map((bar) => bar.value));
  const radius = bars.length > THIN_FROM ? RADIUS_THIN : RADIUS_WIDE;
  const quiet = chartShade(accent, background, 0.5);

  const cell = (width + GAP) / bars.length;
  const barWidth = Math.min(BAR_MAX, Math.max(0, cell - GAP));
  const barHeight = (value: number) =>
    top > 0 ? Math.max(2, (value / top) * (height - BASELINE)) : 2;
  const [columns, setColumns] = useState<ComponentRef<typeof View> | null>(null);
  const [labelViews] = useState((): BarLabels => new Map());
  const shade = (index: number) => (strong === undefined || strong === index ? accent : quiet);
  const placeOf = (index: number): OverlayRect | undefined => {
    const chart = measureRectNow(columns);
    const bar = bars[index];
    if (chart === undefined || bar === undefined) return undefined;
    const left = chart.left + cell * index + (cell - GAP - barWidth) / 2;
    const bottom = chart.bottom - BASELINE;
    return { left, top: bottom - barHeight(bar.value), right: left + barWidth, bottom };
  };
  // An opened bar is asked for its place again later, when its plays may have changed.
  const [latest] = useState(() => new Map([["place", placeOf]]));
  useLayoutEffect(() => {
    latest.set("place", placeOf);
  });
  const open =
    onOpen &&
    ((index: number) =>
      onOpen(index, {
        place: () => latest.get("place")?.(index),
        label: () => measureRectNow(labelViews.get(index)),
        colour: shade(index),
      }));
  const actions = open && chartActions(bars, open);
  const labels = (
    <ChartAxis
      labels={axis}
      bars={bars.length}
      width={width}
      views={open && labelViews}
      hidden={away?.label ? away.index : undefined}
    />
  );
  const drawn = (
    <View pointerEvents="none">
      <View
        ref={setColumns}
        collapsable={false}
        className="flex-row items-end border-b border-separator"
        style={{ height, gap: GAP }}
      >
        {period ? (
          <LayoutAnimationConfig skipEntering>
            {bars.map(({ value }, index) => (
              <ListeningBar
                key={bars.length - index}
                period={period}
                left={cell * index + (cell - GAP - barWidth) / 2}
                width={barWidth}
                height={barHeight(value)}
                color={accent}
                radius={radius}
              />
            ))}
          </LayoutAnimationConfig>
        ) : (
          bars.map(({ value }, index) => (
            <View key={index} className="flex-1 items-center">
              <View
                style={{
                  width: "100%",
                  maxWidth: BAR_MAX,
                  height: barHeight(value),
                  backgroundColor: shade(index),
                  opacity: away?.bar && away.index === index ? 0 : 1,
                  borderTopLeftRadius: radius,
                  borderTopRightRadius: radius,
                }}
              />
            </View>
          ))
        )}
      </View>
      {period ? <MotionSlot swapKey={period}>{labels}</MotionSlot> : labels}
    </View>
  );

  if (open === undefined || actions === undefined)
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={summary}>
        {drawn}
      </View>
    );
  return (
    <View accessible accessibilityLabel={summary} {...actions}>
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
          if (index !== null) open(index);
        }}
      >
        {drawn}
      </Press>
    </View>
  );
}
