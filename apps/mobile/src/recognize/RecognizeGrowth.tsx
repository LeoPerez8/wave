import { fullRadius, ICON, MOTION_MS, type OverlayRect } from "@wave/core";
import { useEffect, useRef, type ComponentRef, type ReactNode } from "react";
import { Dimensions, StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  interpolateColor,
  makeMutable,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { endFlight, returnFlight, startFlight } from "@/motion/flight";
import { useFlightProgress } from "@/motion/FlightLayer";
import { measureRectNow, type Measurable } from "@/motion/measureRect";
import { motionDuration, timingConfig } from "@/motion/motionDuration";
import { useThemeColor } from "@/theme/useThemeColor";

import { BAR, barAt, BARS, CARD_FORMS, pillAt, WAVE_TAKES_OVER, type GrowthPlaces } from "./growth";

/** The flight of Search's Recognize button into its card. */
export const RECOGNIZE_FLIGHT = "recognize";
/** The one part of it, which draws the whole way itself. */
export const RECOGNIZE_PART = "bars";

const NOWHERE: OverlayRect = { left: 0, top: 0, right: 0, bottom: 0 };
/** Where the card's wave stands; the field until the card has laid it out. */
const wavePlace = makeMutable(NOWHERE);
/** How much of the card opening now shows: it forms as the bars reach it. */
let forming: SharedValue<number> | undefined;

/**
 * The Recognize button was tapped: [open] opens the card, which listens from this same call, while
 * the button's bars spread along the field and go down to it.
 */
export const growRecognize = (
  { button, field }: { button: Measurable | null; field: Measurable | null },
  open: () => void,
): void => {
  const at = measureRectNow(button);
  const row = measureRectNow(field);
  if (at === undefined || row === undefined || motionDuration(1) === 0) {
    open();
    return;
  }
  const x = (at.left + at.right - ICON.button.size) / 2;
  const y = (at.top + at.bottom - ICON.button.size) / 2;
  const glyph = { left: x, top: y, right: x + ICON.button.size, bottom: y + ICON.button.size };
  const { width, height } = Dimensions.get("window");
  const whole = { at: { left: 0, top: 0, right: width, bottom: height } };
  wavePlace.set(row);
  startFlight(RECOGNIZE_FLIGHT, {
    ms: MOTION_MS.recognizeGrowth,
    parts: {
      [RECOGNIZE_PART]: {
        draw: { node: () => <Bars glyph={glyph} field={row} /> },
        from: whole,
        to: whole,
      },
    },
  });
  // A clock of its own: the card shows even if the bars never get to it.
  const forms = makeMutable(0);
  const ms = motionDuration(MOTION_MS.recognizeGrowth);
  const [start, end] = CARD_FORMS;
  forms.set(withDelay(ms * start, withTiming(1, timingConfig(ms * (end - start)))));
  forming = forms;
  open();
  forming = undefined;
};

/** How much of the card being opened shows, when it grows from the button. */
export const recognizeForming = (): SharedValue<number> | undefined => forming;

/** The card has more to say than that it's listening: it shows at once, and the bars go. */
export const finishRecognizeGrowth = (forms: SharedValue<number>): void => {
  endFlight(RECOGNIZE_FLIGHT);
  forms.set(withTiming(1, timingConfig(motionDuration(MOTION_MS.tap))));
};

/** The card is closing: its bars go back to the button, from wherever they are. */
export const foldRecognize = (): void => void returnFlight(RECOGNIZE_FLIGHT);

function Bars({ glyph, field }: Omit<GrowthPlaces, "wave">) {
  const progress = useFlightProgress(RECOGNIZE_FLIGHT, 0);
  const [fill, secondary, accent] = useThemeColor(["fill", "secondary", "accent"]);
  const listened = useSharedValue(0);
  useEffect(() => {
    const minute = 60_000;
    listened.set(withTiming(minute, { ...timingConfig(minute), easing: Easing.linear }));
    return () => cancelAnimation(listened);
  }, [listened]);
  const pill = useAnimatedStyle(() =>
    pillAt(progress.get(), { glyph, field, wave: wavePlace.get() }),
  );
  return (
    <>
      <Animated.View
        style={[
          styles.placed,
          { backgroundColor: fill, borderRadius: fullRadius(field.bottom - field.top) },
          pill,
        ]}
      />
      {Array.from({ length: BARS }, (_, n) => (
        <Bar
          key={n}
          n={n}
          glyph={glyph}
          field={field}
          progress={progress}
          listened={listened}
          from={secondary}
          to={accent}
        />
      ))}
    </>
  );
}

function Bar({
  n,
  glyph,
  field,
  progress,
  listened,
  from,
  to,
}: Omit<GrowthPlaces, "wave"> & {
  n: number;
  progress: SharedValue<number>;
  listened: SharedValue<number>;
  from: string;
  to: string;
}) {
  const style = useAnimatedStyle(() => {
    const places = { glyph, field, wave: wavePlace.get() };
    const { x, y, height, opacity } = barAt(n, progress.get(), places, listened.get());
    return {
      opacity,
      backgroundColor: interpolateColor(progress.get(), [0, 0.3], [from, to]),
      transform: [
        { translateX: x - BAR.width / 2 },
        { translateY: y - BAR.height / 2 },
        { scaleY: height / BAR.height },
      ],
    };
  });
  return <Animated.View style={[styles.placed, BAR, styles.bar, style]} />;
}

/** The card's wave ([children]), where the bars land and which takes over from them. */
export function RecognizeLanding({ children }: { children: ReactNode }) {
  const view = useRef<ComponentRef<typeof View>>(null);
  const progress = useFlightProgress(RECOGNIZE_FLIGHT, 1);
  useEffect(() => {
    // The card settles where it stays in its first commits.
    const frame = requestAnimationFrame(() => {
      const place = measureRectNow(view.current);
      if (place !== undefined)
        wavePlace.set(withTiming({ ...place }, timingConfig(motionDuration(MOTION_MS.tap))));
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), WAVE_TAKES_OVER, [0, 1], "clamp"),
  }));
  return (
    <View ref={view} collapsable={false}>
      <Animated.View style={style}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  placed: { position: "absolute", left: 0, top: 0 },
  bar: { borderRadius: fullRadius(BAR.width) },
});
