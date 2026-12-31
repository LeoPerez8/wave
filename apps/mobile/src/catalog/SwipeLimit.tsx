import { ICON, MOTION_MS, rowSwipeReach } from "@wave/core";
import type { ComponentProps } from "react";
import { StyleSheet } from "react-native";
import Animated, {
  createAnimatedComponent,
  useAnimatedProps,
  useAnimatedStyle,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";

import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { layoutDuration, timingConfig } from "@/motion/motionDuration";
import type { ACTION_ICONS } from "@/playback/actionIcons";
import { useThemeColor } from "@/theme/useThemeColor";

import { CELL } from "./grid";

/** Where a dragged row is, and how wide. */
export interface SwipeTravel {
  readonly offsetX: SharedValue<number>;
  readonly width: SharedValue<number>;
}

const SIZE = CELL * 5;
const STROKE = 2.5;
const RADIUS = SIZE / 2 - STROKE - 0.5;
const LENGTH = 2 * Math.PI * RADIUS;
/** Room for the word that replaces the label, whatever the label's width. */
const WORD = CELL * 25;

const ProgressCircle = createAnimatedComponent(Circle);

const reachOf = ({ offsetX, width }: SwipeTravel): number => {
  "worklet";
  return rowSwipeReach({ translationX: offsetX.get(), width: width.get() });
};

/** 1 once letting go runs the action, easing there and back as the row crosses the limit. */
const crossed = (travel: SwipeTravel): number => {
  "worklet";
  return withTiming(
    reachOf(travel) < 1 ? 0 : 1,
    timingConfig(layoutDuration(MOTION_MS.rowRemoval)),
  );
};

/** The ring round an action's icon: it closes as the row nears its limit, then fills to a disc. */
export function LimitRing({
  travel,
  icon: Icon,
  colour,
}: {
  travel: SwipeTravel;
  icon: (typeof ACTION_ICONS)[keyof typeof ACTION_ICONS];
  colour: string;
}) {
  const ground = useThemeColor("background");
  const progress = useAnimatedProps(() => ({
    strokeDashoffset: LENGTH * (1 - reachOf(travel)),
  }));
  // Two animations: one object can't drive two properties.
  const disc = useAnimatedStyle(() => ({
    opacity: crossed(travel),
    transform: [{ scale: crossed(travel) }],
  }));
  const ring = { cx: SIZE / 2, cy: SIZE / 2, r: RADIUS, strokeWidth: STROKE, fill: "none" };
  return (
    <>
      <Svg
        width={SIZE}
        height={SIZE}
        style={[StyleSheet.absoluteFill, { transform: [{ rotate: "-90deg" }] }]}
      >
        <Circle {...ring} stroke={colour} strokeOpacity={0.2} />
        <ProgressCircle
          {...ring}
          stroke={colour}
          strokeDasharray={`${LENGTH} ${LENGTH}`}
          animatedProps={progress}
        />
      </Svg>
      <Animated.View
        className="absolute inset-0 items-center justify-center rounded-full"
        style={[{ backgroundColor: colour }, disc]}
      >
        <Icon size={ICON.settings.size} color={ground} strokeWidth={ICON.button.stroke} />
      </Animated.View>
    </>
  );
}

/** The action's [label], traded for the word that says it can be let go. */
export function LimitWords({
  travel,
  label,
  tone,
  edge,
}: {
  travel: SwipeTravel;
  label: string;
  tone: ComponentProps<typeof Text>["tone"];
  edge: "start" | "end";
}) {
  const { strings } = useLocalisation();
  const before = useAnimatedStyle(() => ({
    opacity: withTiming(
      reachOf(travel) < 1 ? 0.6 : 0,
      timingConfig(layoutDuration(MOTION_MS.rowRemoval)),
    ),
  }));
  const after = useAnimatedStyle(() => ({ opacity: crossed(travel) }));
  const words = { variant: "body", weight: 500, tone, numberOfLines: 1 } as const;
  return (
    <Animated.View>
      <Animated.View style={before}>
        <Text {...words}>{label}</Text>
      </Animated.View>
      <Animated.View
        className={`absolute top-0 ${edge === "start" ? "left-0 items-start" : "right-0 items-end"}`}
        style={[{ width: WORD }, after]}
      >
        <Text {...words}>{strings.itemActions.release}</Text>
      </Animated.View>
    </Animated.View>
  );
}
