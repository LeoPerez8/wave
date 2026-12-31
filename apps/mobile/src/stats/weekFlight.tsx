import {
  MOTION_MS,
  RADIUS,
  statsListening,
  type OverlayRect,
  type StatsListeningChart,
  type StatsListeningInput,
} from "@wave/core";
import { useRef, useState, useSyncExternalStore, type ComponentRef } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TITLE3_SIZE } from "@/components/textVariants";
import { STATS_SUBJECT } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { canCarry, endFlight, flights, type FlightGoal } from "@/motion/flight";
import { useFlightAway } from "@/motion/FlightLayer";
import {
  inSight,
  landedInSight,
  samePlace,
  startSceneFlight,
  useSceneProgress,
} from "@/motion/flightScene";
import { measureRectNow } from "@/motion/measureRect";
import { sceneStep } from "@/motion/sceneStep";
import { useThemeColor } from "@/theme/useThemeColor";

import { ChartAxis } from "./ChartParts";
import { CurveFill } from "./CurveFill";
import { CURVE_HEIGHT, curveGeometry } from "./curveGeometry";
import { weekBarAt, weekLineAt } from "./weekPath";

/** The part of the flight that lands on Stats' chart (`FlightEnd`), which stays hidden meanwhile. */
export const CURVE_PART = "curve";

interface Day {
  readonly bar: OverlayRect;
  readonly quiet: boolean;
  readonly label: string;
}

/** Home's days becoming the curve, once Stats says where its chart is. */
function WeekScene({
  flight,
  days,
  chart,
}: {
  flight: string;
  days: readonly Day[];
  chart: StatsListeningChart;
}) {
  const landing = useSyncExternalStore(
    flights.subscribe,
    () => flights.get().get(flight)?.parts[CURVE_PART],
  );
  const progress = useSceneProgress();
  const accent = useThemeColor("accent");
  const width = useWindowDimensions().width - 2 * grid.margin;
  const { line, fill, points } = curveGeometry(chart, width);
  const at = landing !== undefined && canCarry(landing) ? landing.toNow : undefined;
  if (at === undefined) return null;
  return (
    <>
      {days.map((day, index) => (
        <DayBar key={index} day={day} index={index} point={points[index]!} chart={at} />
      ))}
      <Curve progress={progress} at={at} width={width}>
        <Svg width={width} height={CURVE_HEIGHT}>
          <Path d={line} fill="none" stroke={accent} strokeWidth={3} strokeLinecap="round" />
        </Svg>
      </Curve>
      <Ending progress={progress} at={at}>
        <Svg width={width} height={CURVE_HEIGHT}>
          <CurveFill id="weekFill" path={fill} colour={accent} />
        </Svg>
        <ChartAxis labels={chart.axis} bars={points.length} width={width} />
      </Ending>
    </>
  );
}

function DayBar({
  day,
  index,
  point,
  chart,
}: {
  day: Day;
  index: number;
  point: { readonly x: number; readonly y: number };
  chart: SharedValue<FlightGoal>;
}) {
  const progress = useSceneProgress();
  const { bar } = day;
  const moves = useAnimatedStyle(() => weekBarAt(progress.get(), index, bar, point, chart.get()));
  const middle = (bar.left + bar.right) / 2;
  const labelMoves = useAnimatedStyle(() => {
    const now = weekBarAt(progress.get(), index, bar, point, chart.get());
    return {
      opacity: 1 - sceneStep(progress.get(), 0.5, 0.7),
      transform: [
        { translateX: now.left + now.width / 2 - middle },
        { translateY: now.top + now.height - bar.bottom },
      ],
    };
  });
  return (
    <>
      <Animated.View
        className={day.quiet ? "bg-fill" : "bg-accent"}
        style={[{ position: "absolute", borderRadius: RADIUS.row }, moves]}
      />
      <Animated.View
        style={[
          {
            position: "absolute",
            left: middle - CELL * 3,
            width: CELL * 6,
            top: bar.bottom + CELL / 2,
            alignItems: "center",
          },
          labelMoves,
        ]}
      >
        <Text variant="footnote" tone="secondary" numberOfLines={1}>
          {day.label}
        </Text>
      </Animated.View>
    </>
  );
}

/** The line, uncovered from its first day to its last. */
function Curve({
  progress,
  at,
  width,
  children,
}: {
  progress: SharedValue<number>;
  at: SharedValue<FlightGoal>;
  width: number;
  children: React.ReactNode;
}) {
  const draws = useAnimatedStyle(() => ({
    width: weekLineAt(progress.get(), width),
    transform: [{ translateX: at.get().left }, { translateY: at.get().top }],
  }));
  return (
    <Animated.View
      style={[{ position: "absolute", height: CURVE_HEIGHT, overflow: "hidden" }, draws]}
    >
      <View style={{ width }}>{children}</View>
    </Animated.View>
  );
}

/** What the chart has besides its line, there by the time the real one shows. */
function Ending({
  progress,
  at,
  children,
}: {
  progress: SharedValue<number>;
  at: SharedValue<FlightGoal>;
  children: React.ReactNode;
}) {
  const arrives = useAnimatedStyle(() => ({
    opacity: sceneStep(progress.get(), 0.65, 0.95),
    transform: [{ translateX: at.get().left }, { translateY: at.get().top }],
  }));
  return <Animated.View style={[{ position: "absolute" }, arrives]}>{children}</Animated.View>;
}

/**
 * The flight from Home's week to Stats: the title goes to the header and the seven bars spread
 * until their tops are the curve's points. Back undoes it while the chart is still in sight.
 */
export function useWeekFlight(input: StatsListeningInput | undefined) {
  const { language, strings } = useLocalisation();
  const title = useRef<ComponentRef<typeof View>>(null);
  const row = useRef<ComponentRef<typeof View>>(null);
  const [bars] = useState(() => new Map<number, ComponentRef<typeof View> | null>());
  const [flown, setFlown] = useState("");
  const titleAway = useFlightAway(flown, "name", "from");
  const barsAway = useFlightAway(flown, "scene", "from");

  const fly = (days: readonly { readonly label: string | undefined; readonly ratio: number }[]) => {
    const chart = input && statsListening(input, language)?.chart;
    const place = measureRectNow(row.current);
    if (chart == null || place === undefined || !inSight(place)) return;
    const measured = days.map((day, index) => ({
      bar: measureRectNow(bars.get(index)),
      quiet: day.ratio === 0,
      label: day.label ?? "",
    }));
    const drawn = measured.filter((day): day is Day => day.bar !== undefined);
    if (drawn.length !== chart.bars.length) return;
    // One still on its way home gives its bars back to the new one.
    if (flights.get().has(flown)) endFlight(flown);
    const key = startSceneFlight(STATS_SUBJECT, {
      ms: MOTION_MS.weekToCurve,
      still: (own) =>
        samePlace(measureRectNow(row.current), place) && landedInSight(own, CURVE_PART),
      draw: (own) => <WeekScene flight={own} days={drawn} chart={chart} />,
      parts: {
        name: {
          draw: { text: strings.home.sections.stats, weight: 400 },
          from: { at: () => title.current, size: TITLE3_SIZE },
          window: [0.05, 0.6],
        },
        // Only says where the chart is: the scene draws the way there.
        [CURVE_PART]: { draw: { shape: "transparent" }, from: { at: place } },
      },
    });
    if (key !== undefined) setFlown(key);
  };

  return {
    title,
    row,
    bar: (index: number) => (view: ComponentRef<typeof View> | null) => {
      bars.set(index, view);
    },
    titleAway,
    barsAway,
    fly,
  };
}
