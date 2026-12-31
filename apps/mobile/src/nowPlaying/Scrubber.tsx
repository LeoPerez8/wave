import { easeOutExpo } from "@/motion/easeOutExpo";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import {
  MOTION_MS,
  PROGRESS_BAR,
  currentEntry,
  networkSignalLabel,
  extrapolatePosition,
  formatDuration,
  formatRemaining,
  progressBarOnPixels,
  progressBarPaths,
  scrubHitSlop,
  scrubPosition,
  type ProgressBarShape,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { PixelRatio, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import Animated, {
  createAnimatedComponent,
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { type CircleProps, type PathProps } from "react-native-svg";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { withUniwind } from "uniwind";

import { Text } from "@/components/Text";
import { textStyle } from "@/components/textVariants";
import { perfCount, useRenderCount } from "@/perf/perf";
import { MotionSwap } from "@/motion/MotionSwap";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { seekTo } from "@/playback/actions";
import { useNetworkSignal } from "@/playback/networkSignal";
import { playbackState, positionState } from "@/playback/Player";
import { queueState } from "@/playback/Queue";
import { useThemeColor } from "@/theme/useThemeColor";

import { NONE, useBarMotion } from "./barMotion";
import { playhead, usePlayheadDuration } from "./playhead";
import { TOUCH_HEIGHT } from "./scrubberAir";
import { ScrubberWaveLayers } from "./ScrubberWaveLayers";

/** How far a screen reader's increment / decrement moves the playhead. */
const STEP_MS = 10_000;

/** Grows the touch box to Core's grab reach beyond the layout, so nothing around it moves. */
const HIT_SLOP = scrubHitSlop(TOUCH_HEIGHT);

/** Tall enough for the highest crest a finger lifts, with half its line. */
const HEIGHT = Math.ceil(
  2 * (PROGRESS_BAR.amplitude + PROGRESS_BAR.touchLift + PROGRESS_BAR.speedLift) +
    PROGRESS_BAR.heldStroke,
);
/** Reaches past each end of the bar, so the biggest dot is drawn whole there, edges included. */
const OVERHANG = Math.ceil(PROGRESS_BAR.heldDotRadius + PROGRESS_BAR.dotSwell + 1);

const AnimatedTextInput = withUniwind(createAnimatedComponent(TextInput));

/** The live times are text inputs, so they take Footnote's classes and style straight. */
const TIME = textStyle("footnote", { tone: "secondary", tabular: true });

/** Lets go of a release once JavaScript has dealt with it, unless the finger let go again since. */
const letGo = (released: SharedValue<number>, at: number): void => {
  "worklet";
  if (released.get() === at) released.set(NONE);
};

/** The playing entry's key: a seek only applies to the song the finger was on. */
const playingKey = (): string | null => currentEntry(queueState.get())?.key ?? null;

/**
 * The playhead: an accent wave up to a dot, then a quiet line that is straight until something
 * moves it (Core's `progressBar`); under them, elapsed and remaining time. Touch anywhere on it, or
 * a little above or below its box (Core's `scrubHitSlop`), and drag to scrub: the track seeks when
 * the finger lifts. A tap seeks to the point it touched.
 *
 * The finger is followed on the UI thread: the bar and the times move with it
 * while JavaScript is busy, and JavaScript hears only the release, which it
 * seeks to. The release stays on screen until a render shows the seek.
 */
export function Scrubber() {
  const { strings } = useLocalisation();
  const ofTime = strings.playbackText.ofTime;
  useRenderCount("Scrubber");
  const durationMs = usePlayheadDuration();
  const entryKey = useSyncExternalStore(queueState.subscribe, playingKey);
  const [width, setWidth] = useState(0);
  const duration = durationMs ?? 0;
  const enabled = duration > 0;
  const playing = useSyncExternalStore(
    playbackState.subscribe,
    () => playbackState.get().playWhenReady,
  );
  // The network signal (#1498): the reason takes the time left's place.
  const { signal } = useNetworkSignal();
  const reasonText = networkSignalLabel(signal, strings);
  const reason = useSharedValue(reasonText ?? "");
  useLayoutEffect(() => reason.set(reasonText ?? ""), [reason, reasonText]);
  const reduceMotion = useReducedMotion();
  const timeShown = useSharedValue(reasonText === null ? 1 : 0);
  const waits = reasonText !== null;
  useLayoutEffect(() => {
    const target = waits ? 0 : 1;
    timeShown.set(
      reduceMotion
        ? target
        : withTiming(target, {
            ...timingConfig(motionDuration(MOTION_MS.tabSwitch)),
            easing: easeOutExpo,
          }),
    );
  }, [timeShown, waits, reduceMotion]);
  const timeStyle = useAnimatedStyle(() => ({ opacity: timeShown.get() }));

  // The shared playhead and the finger both stay on the UI thread.
  const bar = useSharedValue({ width, durationMs: duration });
  const entry = useSharedValue(entryKey);
  // Where the finger points while it's down.
  const scrub = useSharedValue(NONE);
  // The entry the finger went down on.
  const grabbed = useSharedValue<string | null>(null);
  // Where the finger let go, shown until JavaScript has seeked there or dropped the seek.
  const released = useSharedValue(NONE);
  const { shape, wake, seek } = useBarMotion({
    width,
    durationMs: duration,
    playing,
    signal,
    scrub,
    released,
  });
  useLayoutEffect(() => bar.set({ width, durationMs: duration }), [bar, width, duration]);
  useLayoutEffect(() => entry.set(entryKey), [entry, entryKey]);

  // A seek made: the first render after it shows it, then the bar lets go of the release.
  const seeked = useRef<number | null>(null);
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  useLayoutEffect(() => {
    const at = seeked.current;
    if (at === null) return;
    seeked.current = null;
    scheduleOnUI(letGo, released, at);
  });

  const commit = useCallback(
    (at: number, key: string | null) => {
      perfCount("scrub.release");
      // The song changed under the finger (a skip, the queue moving on): the
      // release was meant for the one before, so nothing seeks.
      if (key !== playingKey()) {
        scheduleOnUI(letGo, released, at);
        return;
      }
      seekTo(at, "scrubber");
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      seeked.current = at;
      rerender();
    },
    [released],
  );

  const at = useCallback(
    (x: number): number => {
      "worklet";
      const { width: barWidth, durationMs: barDuration } = bar.get();
      return scrubPosition({ x, width: barWidth, durationMs: barDuration });
    },
    [bar],
  );
  const pan = usePanGesture(
    useMemo(() => {
      return {
        enabled,
        hitSlop: HIT_SLOP,
        minDistance: 0,
        onActivate: (event: { x: number }) => {
          "worklet";
          grabbed.set(entry.get());
          scrub.set(at(event.x));
          wake();
        },
        onUpdate: (event: { x: number }) => {
          "worklet";
          scrub.set(at(event.x));
          wake();
        },
        onDeactivate: (event: { x: number; canceled: boolean }) => {
          "worklet";
          scrub.set(NONE);
          wake();
          if (event.canceled) return;
          const target = at(event.x);
          released.set(target);
          scheduleOnRN(commit, target, grabbed.get());
        },
      };
    }, [enabled, at, entry, grabbed, scrub, released, commit, wake]),
  );
  // The pan starts on the finger's first movement, so a finger that lifts
  // without moving never starts it: that touch is a tap, and seeks as a release does.
  const tap = useTapGesture(
    useMemo(
      () => ({
        enabled,
        hitSlop: HIT_SLOP,
        // A tap activates as the finger lifts.
        onActivate: (event: { x: number }) => {
          "worklet";
          const target = at(event.x);
          released.set(target);
          seek(false);
          scheduleOnRN(commit, target, entry.get());
        },
      }),
      [enabled, at, entry, released, commit, seek],
    ),
  );
  // A touch is one or the other, so it seeks once.
  const gesture = useExclusiveGestures(pan, tap);

  // The position on show: the finger's, a release's, or the playhead's.
  const shown = useDerivedValue(() => {
    const finger = scrub.get();
    const release = released.get();
    const ms = finger !== NONE ? finger : release !== NONE ? release : playhead.positionMs.get();
    return Math.min(ms, bar.get().durationMs);
  });
  // As text, so a frame that changes no pixel stops here and rebuilds no path.
  const pixels = PixelRatio.get();
  const onPixels = useDerivedValue(() => JSON.stringify(progressBarOnPixels(shape.get(), pixels)));
  const drawn = useDerivedValue(() => {
    const now = JSON.parse(onPixels.get()) as ProgressBarShape;
    return { ...progressBarPaths(now), stroke: now.stroke, join: now.join, dot: now.dotRadius };
  });
  const remainingLineProps = useAnimatedProps<PathProps>(() => ({
    d: drawn.get().remaining,
    strokeWidth: drawn.get().stroke,
  }));
  const elapsedLineProps = useAnimatedProps<PathProps>(() => ({
    d: drawn.get().elapsed,
    strokeWidth: drawn.get().stroke,
  }));
  const dotProps = useAnimatedProps<CircleProps>(() => ({
    cx: drawn.get().join,
    r: drawn.get().dot,
  }));

  // Native text props follow the same UI-thread position, including during a drag.
  const elapsedProps = useAnimatedProps(() => {
    const text = formatDuration(shown.get());
    return { text, defaultValue: text, accessibilityLabel: text } as TextInputProps;
  });
  const remainingProps = useAnimatedProps(() => {
    const length = bar.get().durationMs;
    const text = length > 0 ? formatRemaining(shown.get(), length) : "–:––";
    return { text, defaultValue: text, accessibilityLabel: text } as TextInputProps;
  });
  const accessibilityProps = useAnimatedProps(() => {
    const why = reason.get();
    const time = `${formatDuration(shown.get())} ${ofTime} ${formatDuration(bar.get().durationMs)}`;
    return { accessibilityValue: { text: why === "" ? time : `${time}, ${why}` } };
  });

  const [accent, tertiary] = useThemeColor(["accent", "tertiary"]);

  return (
    <View>
      <GestureDetector gesture={gesture}>
        <Animated.View
          animatedProps={accessibilityProps}
          accessible
          accessibilityRole="adjustable"
          accessibilityState={{ disabled: !enabled }}
          accessibilityLabel={currentLocalisation().strings.playbackText.playbackPosition}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(event) => {
            const step = event.nativeEvent.actionName === "increment" ? STEP_MS : -STEP_MS;
            const positionMs = extrapolatePosition(positionState.get(), Date.now());
            if (enabled) seekTo(Math.min(duration, Math.max(0, positionMs + step)), "scrubber");
          }}
          className="justify-center"
          style={{ height: TOUCH_HEIGHT }}
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        >
          {width > 0 && (
            <ScrubberWaveLayers
              width={width}
              height={HEIGHT}
              overhang={OVERHANG}
              remainingProps={remainingLineProps}
              elapsedProps={elapsedLineProps}
              dotProps={dotProps}
              accent={accent}
              tertiary={tertiary}
            />
          )}
        </Animated.View>
      </GestureDetector>
      {/* The times take no touches, so the grab area's lower edge reaches the bar through them. */}
      <View pointerEvents="none" className="flex-row justify-between">
        {/* Text reserves the original line box; the native values draw over it. */}
        <Text
          accessible={false}
          variant="footnote"
          tone="secondary"
          tabular
          style={styles.placeholder}
        >
          0:00
        </Text>
        <Text
          accessible={false}
          variant="footnote"
          tone="secondary"
          tabular
          style={styles.placeholder}
        >
          –:––
        </Text>
        <Animated.View pointerEvents="none" className="flex-row" style={StyleSheet.absoluteFill}>
          <AnimatedTextInput
            editable={false}
            accessibilityRole="text"
            underlineColorAndroid="transparent"
            animatedProps={elapsedProps}
            className={`flex-1 ${TIME.className}`}
            style={[TIME.style, styles.liveTime]}
          />
          <Animated.View className="flex-1 flex-row" style={timeStyle}>
            <AnimatedTextInput
              editable={false}
              accessibilityRole="text"
              underlineColorAndroid="transparent"
              animatedProps={remainingProps}
              className={`flex-1 ${TIME.className}`}
              style={[TIME.style, styles.liveTime, styles.trailing]}
            />
          </Animated.View>
        </Animated.View>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.reason]}>
          <MotionSwap swapKey={reasonText ?? undefined} align="end">
            {waits && (
              <Text variant="footnote" tone="secondary">
                {reasonText}
              </Text>
            )}
          </MotionSwap>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // A TextInput's own padding and box would move the digits off the Text's.
  liveTime: { padding: 0, margin: 0, textAlignVertical: "top" },
  placeholder: { opacity: 0 },
  reason: { alignItems: "flex-end" },
  trailing: { textAlign: "right" },
});
