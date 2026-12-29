import {
  chartBarAt,
  listeningReadouts,
  MOTION_MS,
  type StatsListeningChart,
  type StatsListeningInput,
  type StatsFigure,
} from "@wave/core";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { Platform, View, useWindowDimensions } from "react-native";
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  useHoverGesture,
  useSimultaneousGestures,
  useTapGesture,
} from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import Animated, { FadeInDown, FadeOutUp, useSharedValue } from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Stop, Path, Line, Circle, Rect } from "react-native-svg";

import { CELL, grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { Text } from "@/components/Text";
import { openHistoryAt, openStatsTimeListened } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { motionDuration, useReducedMotion } from "@/motion/motionDuration";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";
import { chartActions } from "./chartActions";
import { ChartAxis } from "./ChartParts";

const HEIGHT = 128;
const TAP_SLOP = 8;
const INSPECTION_MS = 350;

/** Keep each number in one accessible group. Only the changed digits roll. */
function Figure({ fact, compact, wrap }: { fact: StatsFigure; compact: boolean; wrap: boolean }) {
  const reduced = useReducedMotion();
  const duration = motionDuration(MOTION_MS.tabSwitch);
  return (
    <View
      accessible
      accessibilityLabel={fact.label + ", " + fact.spoken}
      style={{ width: "50%", paddingRight: CELL }}
    >
      {wrap || reduced ? (
        <Text tabular variant={compact ? "title2" : "title1"}>
          {fact.value}
        </Text>
      ) : (
        <View className="flex-row items-baseline">
          {Array.from(fact.value, (c, i) =>
            /\d/.test(c) ? (
              <View key={i} className="overflow-hidden">
                <Animated.View
                  key={c}
                  entering={FadeInDown.duration(duration)}
                  exiting={FadeOutUp.duration(duration)}
                >
                  <Text variant={compact ? "title2" : "title1"} tabular>
                    {c}
                  </Text>
                </Animated.View>
              </View>
            ) : (
              <Text key={i} variant="body" tone="secondary">
                {c}
              </Text>
            ),
          )}
        </View>
      )}
      <Text variant="footnote" tone="secondary">
        {fact.label}
      </Text>
    </View>
  );
}

/** Midpoint controls keep the curve inside its neighbours, including zero days. */
function geometry(chart: StatsListeningChart, width: number) {
  const peak = Math.max(1, ...chart.bars.map((b) => b.value));
  const pitch = width / chart.bars.length;
  const points = chart.bars.map(({ value }, i) => ({
    x: (i + 0.5) * pitch,
    y: HEIGHT - 8 - (value / peak) * (HEIGHT - 16),
  }));
  const first = points[0]!;
  let line = "M" + first.x + " " + first.y;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!,
      next = points[i]!,
      mid = (prev.x + next.x) / 2;
    line += " C" + mid + " " + prev.y + " " + mid + " " + next.y + " " + next.x + " " + next.y;
  }
  return { line, fill: line + " V" + HEIGHT + " H" + first.x + " Z", points };
}

/** Observe down without claiming a vertical scroll. The native recognizers distinguish a tap from inspection. */
function NativeInspection({
  width,
  count,
  select,
  openAt,
  children,
}: {
  width: number;
  count: number;
  select: (index: number | null) => void;
  openAt: (x: number) => void;
  children: ReactNode;
}) {
  const point = useSharedValue<number | null>(null);
  const follow = (x: number) => {
    "worklet";
    const next = Math.max(0, Math.min(count - 1, Math.floor((x / width) * count)));
    if (next === point.get()) return;
    point.set(next);
    scheduleOnRN(select, next);
  };
  const inspect = (event: { x: number }) => {
    "worklet";
    follow(event.x);
  };
  const clear = () => {
    "worklet";
    if (point.get() !== null) {
      point.set(null);
      scheduleOnRN(select, null);
    }
  };
  const hover = useHoverGesture({ onBegin: inspect, onUpdate: inspect, onFinalize: clear });
  const pan = usePanGesture({
    activeOffsetX: [-TAP_SLOP, TAP_SLOP],
    failOffsetY: [-TAP_SLOP, TAP_SLOP],
    onBegin: inspect,
    onUpdate: inspect,
    onFinalize: clear,
  });
  const tap = useTapGesture({
    maxDuration: INSPECTION_MS,
    maxDistance: TAP_SLOP,
    runOnJS: true,
    onActivate: (event) => openAt(event.x),
  });
  const touch = useExclusiveGestures(pan, tap);
  const gesture = useSimultaneousGestures(touch, hover);
  return (
    <GestureDetector gesture={gesture}>
      <View collapsable={false}>{children}</View>
    </GestureDetector>
  );
}

export function ListeningCurve({
  listening,
  chart,
}: {
  listening: StatsListeningInput;
  chart: StatsListeningChart;
}) {
  const { language, strings } = useLocalisation();
  const window = useWindowDimensions();
  const width = window.width - 2 * grid.margin;
  const [accent, background] = useThemeColor(["accent", "background"]);
  const readouts = useMemo(() => listeningReadouts(listening, language), [listening, language]);
  const { line, fill, points } = useMemo(() => geometry(chart, width), [chart, width]);
  const [index, setIndex] = useState<number | null>(null);
  const selected = index === null ? undefined : points[index];
  const current = index === null ? readouts.total : (readouts.points[index] ?? readouts.total);
  const touch = useRef({ x: 0, y: 0, moved: false, at: 0 });
  const reset = () => setIndex(null);
  const inspect = (x: number) =>
    setIndex(Math.max(0, Math.min(points.length - 1, Math.floor((x / width) * points.length))));
  function start(x: number, y: number) {
    touch.current = { x, y, at: Date.now(), moved: false };
    inspect(x);
  }
  function move(x: number, y: number) {
    const t = touch.current;
    if (Math.abs(x - t.x) > TAP_SLOP || Math.abs(y - t.y) > TAP_SLOP) t.moved = true;
    inspect(x);
  }
  function open(i: number) {
    const id = chart.bars[i]?.playId;
    if (id != null) openHistoryAt(id);
  }

  const wrap =
    window.fontScale > 1.1 || width < 288 || readouts.total.facts.some((f) => f.value.length > 12);
  const compact = wrap || width < 320 || readouts.total.facts.some((f) => f.value.length > 10);
  function openAt(x: number) {
    const i = chartBarAt(
      chart.bars.map((b) => b.playId != null),
      width,
      x,
    );
    if (i !== null) open(i);
  }
  const drawn = (
    <View pointerEvents="none">
      <Svg width={width} height={HEIGHT}>
        <Defs>
          <LinearGradient id="listeningFill" x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0%" stopColor={accent} stopOpacity={0.3} />
            <Stop offset="100%" stopColor={accent} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Path d={fill} fill="url(#listeningFill)" />
        <Path d={line} fill="none" stroke={accent} strokeWidth={3} strokeLinecap="round" />
        {selected && (
          <>
            <Rect
              x={selected.x}
              y={0}
              height={HEIGHT}
              width={width - selected.x}
              fill={background}
              opacity={0.55}
            />
            <Line
              x1={selected.x}
              x2={selected.x}
              y1={0}
              y2={HEIGHT}
              stroke={accent}
              opacity={0.55}
            />
            <Circle cx={selected.x} cy={selected.y} r={10} fill={accent} opacity={0.18} />
            <Circle
              cx={selected.x}
              cy={selected.y}
              r={6}
              fill={accent}
              stroke={background}
              strokeWidth={2}
            />
          </>
        )}
      </Svg>
      <ChartAxis labels={chart.axis} bars={points.length} width={width} />
    </View>
  );
  const longest = Math.max(
    readouts.total.title.length,
    ...readouts.points.map((p) => p.title.length),
  );
  const titleLines = Math.max(1, Math.ceil((longest * 10 * window.fontScale) / (width - 32)));
  return (
    <TitledSection
      titleLines={titleLines}
      title={current.title}
      top={CELL * 2}
      open={{
        hint: strings.stats.opens(strings.statsListening.title),
        onPress: () => openStatsTimeListened(listening.period),
      }}
    >
      <View className="flex-row">
        {current.facts.map((fact, i) => (
          <Figure key={i} fact={fact} compact={compact} wrap={wrap} />
        ))}
      </View>
      <View
        style={{ marginTop: CELL * 2, ...(Platform.OS === "web" ? { touchAction: "pan-y" } : {}) }}
        accessible
        accessibilityLabel={chart.summary}
        {...chartActions(chart.bars, open)}
        {...(Platform.OS === "web"
          ? ({
              onPointerDown: ({ nativeEvent: e }) => start(e.offsetX, e.offsetY),
              onPointerMove: ({ nativeEvent: e }) => move(e.offsetX, e.offsetY),
              onPointerUp: ({ nativeEvent: e }) => {
                if (e.pointerType !== "mouse") reset();
              },
              onPointerCancel: reset,
              onPointerLeave: reset,
            } satisfies import("react-native").ViewProps)
          : {})}
      >
        {Platform.OS === "web" ? (
          <Press
            motion="none"
            accessible={false}
            onTouchStart={({ nativeEvent: e }) => {
              if (Number.isFinite(e.locationX)) start(e.locationX, e.locationY);
            }}
            onTouchMove={({ nativeEvent: e }) => {
              if (Number.isFinite(e.locationX)) move(e.locationX, e.locationY);
            }}
            onTouchEnd={reset}
            onTouchCancel={() => {
              touch.current.moved = true;
              reset();
            }}
            onPress={() => {
              const t = touch.current;
              if (t.moved || Date.now() - t.at > INSPECTION_MS) return;
              openAt(t.x);
            }}
          >
            {drawn}
          </Press>
        ) : (
          <NativeInspection width={width} count={points.length} select={setIndex} openAt={openAt}>
            {drawn}
          </NativeInspection>
        )}
      </View>
    </TitledSection>
  );
}
