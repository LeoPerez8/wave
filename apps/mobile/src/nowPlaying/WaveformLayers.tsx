import { formatDuration } from "@wave/core";
import { useEffect, useMemo } from "react";
import { StyleSheet, TextInput, type TextInputProps, View } from "react-native";
import Animated, {
  createAnimatedComponent,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Path, type PathProps } from "react-native-svg";
import { withUniwind } from "uniwind";

import { textStyle } from "@/components/textVariants";
import { useThemeColor } from "@/theme/useThemeColor";

import { studyPeaks } from "./waveformStudy";

const AnimatedPath = createAnimatedComponent(Path);
const AnimatedTextInput = withUniwind(createAnimatedComponent(TextInput));

const BAR = 3;
const STEP = BAR + 2;
/** How far from the playhead the bars answer the music and the finger. */
const REACH = 20;
const BUBBLE_WIDTH = 56;
const BUBBLE_HEIGHT = 28;
const TIME = textStyle("footnote", { tabular: true });

type WaveformLayersProps = {
  songKey: string | null;
  width: number;
  height: number;
  playing: boolean;
  /** The playhead in dp from the left end, and in milliseconds. */
  join: SharedValue<number>;
  shown: SharedValue<number>;
  /** 0 at rest, 1 under a finger. */
  pressure: SharedValue<number>;
  accent: string;
  rest: string;
};

/** Study after React Bits Pro's Waveform Player: the song's bars are the progress bar. */
export function WaveformLayers({
  songKey,
  width,
  height,
  playing,
  join,
  shown,
  pressure,
  accent,
  rest,
}: WaveformLayersProps) {
  const reduceMotion = useReducedMotion();
  const ground = useThemeColor("surface");
  const count = Math.floor((width + STEP - BAR) / STEP);
  const peaks = useMemo(() => studyPeaks(songKey ?? "", count), [songKey, count]);
  const grown = useSharedValue(reduceMotion ? 1 : 0);
  const live = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) {
      grown.set(1);
      return;
    }
    grown.set(0);
    grown.set(withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) }));
  }, [songKey, reduceMotion, grown]);
  useEffect(() => {
    live.set(withTiming(playing && !reduceMotion ? 1 : 0, { duration: 220 }));
  }, [playing, reduceMotion, live]);

  const bars = useDerivedValue(() => {
    const centre = height / 2;
    const at = join.get();
    const ms = shown.get();
    const growth = grown.get();
    const loud = live.get() * (1 - pressure.get());
    let d = "";
    for (let i = 0; i < peaks.length; i++) {
      const x = i * STEP + BAR / 2;
      const away = (x - at) / REACH;
      const near = Math.exp(-away * away);
      const beat = 0.5 + 0.5 * Math.sin(ms / 95 + i * 1.9);
      const start = (0.6 * i) / peaks.length;
      const intro = Math.max(0, Math.min(1, (growth - start) / 0.4));
      const level = peaks[i]! * (1 + near * (0.45 * loud * beat + 0.3 * pressure.get()));
      const tall = Math.max(BAR, Math.min(height, level * height * 0.84 * intro));
      const half = (tall - BAR) / 2 + 0.01;
      d += `M${x} ${(centre - half).toFixed(2)}V${(centre + half).toFixed(2)}`;
    }
    return d;
  });
  const barProps = useAnimatedProps<PathProps>(() => ({ d: bars.get() }));
  const playedStyle = useAnimatedStyle(() => ({ width: Math.max(0, join.get()) }));
  const bubbleStyle = useAnimatedStyle(() => ({
    opacity: pressure.get(),
    transform: [
      {
        translateX: Math.max(0, Math.min(width - BUBBLE_WIDTH, join.get() - BUBBLE_WIDTH / 2)),
      },
      { translateY: 4 * (1 - pressure.get()) },
    ],
  }));
  const bubbleProps = useAnimatedProps(() => {
    const text = formatDuration(shown.get());
    return { text, defaultValue: text } as TextInputProps;
  });

  const layer = (stroke: string) => (
    <Svg width={width} height={height} pointerEvents="none">
      <AnimatedPath
        animatedProps={barProps}
        stroke={stroke}
        strokeWidth={BAR}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
  return (
    <View pointerEvents="none" style={{ width, height }}>
      {layer(rest)}
      <Animated.View style={[styles.played, { height }, playedStyle]}>
        {layer(accent)}
      </Animated.View>
      <Animated.View style={[styles.bubble, { backgroundColor: ground }, bubbleStyle]}>
        <AnimatedTextInput
          editable={false}
          underlineColorAndroid="transparent"
          animatedProps={bubbleProps}
          className={TIME.className}
          style={[TIME.style, styles.time]}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  played: { position: "absolute", left: 0, top: 0, overflow: "hidden" },
  bubble: {
    position: "absolute",
    left: 0,
    top: -BUBBLE_HEIGHT - 4,
    width: BUBBLE_WIDTH,
    height: BUBBLE_HEIGHT,
    borderRadius: BUBBLE_HEIGHT / 2,
    justifyContent: "center",
  },
  time: { width: BUBBLE_WIDTH, padding: 0, margin: 0, textAlign: "center" },
});
