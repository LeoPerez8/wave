import { drawnTextSize, MOTION_MS } from "@wave/core";
import { drawnTextSizes } from "@/native/drawnTextSizes";
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import { AppState, View } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { CELL, FOOTNOTE_LINE } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import type { MagicOpeningStatus } from "@/playback/magicOpeningStatus";
import { magicSession } from "@/playback/magicSessionStore";
import { createMagicLines, needsMagicDots } from "./magicLines";

const book = createMagicLines(() => Math.random());

const foreground = () => AppState.currentState === "active";
const watchForeground = (change: () => void) => {
  const subscription = AppState.addEventListener("change", change);
  return () => subscription.remove();
};

/** A stable space for two lines, or three at larger text sizes. */
export const magicLineHeight = (fontScale: number, lines: number) =>
  Math.ceil(drawnTextSize(drawnTextSizes(fontScale), FOOTNOTE_LINE) * lines) + CELL * 2;

function Pulse({
  time,
  index,
  dot = false,
}: {
  time: SharedValue<number>;
  index: number;
  dot?: boolean;
}) {
  const style = useAnimatedStyle(() => {
    const beat = (1 + Math.sin(time.get() - index * 1.4)) / 2;
    return dot ? { opacity: 0.35 + beat * 0.65 } : { transform: [{ scaleY: 0.27 + beat * 0.73 }] };
  });
  return (
    <Animated.View
      className="rounded-full bg-accent"
      style={[{ width: 3, height: dot ? 3 : 24 - 5 * Math.abs(index - 2) }, style]}
    />
  );
}

function ChangingLine({
  line,
  moving,
  time,
  lines,
}: {
  line: string;
  moving: boolean;
  time: SharedValue<number>;
  lines: number;
}) {
  const shown = useSharedValue(moving ? 0 : 1);
  useEffect(() => {
    if (moving) shown.set(withTiming(1, timingConfig(motionDuration(MOTION_MS.tileCrossfade))));
    else shown.set(1);
  }, [moving, shown]);
  const style = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ translateY: (1 - shown.get()) * 8 }],
  }));
  return (
    <Animated.View className="flex-1 flex-row items-center" style={style}>
      <Text variant="footnote" tone="accent" weight={500} className="shrink" numberOfLines={lines}>
        {line}
      </Text>
      {needsMagicDots(line) && (
        <View className="flex-row" style={{ gap: 2, marginLeft: 3, paddingTop: CELL }}>
          {[0, 1, 2].map((i) => (
            <Pulse key={i} time={time} index={i} dot />
          ))}
        </View>
      )}
    </Animated.View>
  );
}

/** The phase is accessible. Decorative copy stays off the accessibility tree as it rotates. */
export function MagicOpeningLine({
  status,
  height,
  visible,
  lines,
}: {
  status: MagicOpeningStatus;
  height: number;
  visible: boolean;
  lines: number;
}) {
  const session = useSyncExternalStore(magicSession.subscribe, magicSession.get);
  const text = useLocalisation().strings.playbackText;
  const active = useSyncExternalStore(watchForeground, foreground);
  const reduced = useReducedMotion();
  const moving = visible && active && !reduced;
  const { phase, family } = status;
  const [rotation] = useState(() =>
    book.forOpening(
      status.generation ?? status,
      text,
      session?.seed.title.trim() ?? "",
      session?.radioSeed?.artists[0]?.trim() ?? session?.radioArtists?.[0]?.trim() ?? "",
    ),
  );
  const [line, setLine] = useState(() => rotation.current(phase, family));
  const draw = useEffectEvent(() => setLine(rotation.next(phase, family)));
  const time = useSharedValue(0);
  useEffect(() => {
    if (!moving) return;
    time.set(0);
    const beat = timingConfig(motionDuration(MOTION_MS.tileCrossfade * 4));
    time.set(withRepeat(withTiming(Math.PI * 2, beat), -1, false, undefined, beat.reduceMotion));
    const timer = setInterval(() => draw(), 3400);
    return () => {
      clearInterval(timer);
      cancelAnimation(time);
    };
  }, [moving, time]);
  const label = phase === "search" ? text.magicSearching : text.magicRefining;
  return (
    <View
      style={{ height }}
      className="justify-center"
      accessible
      accessibilityState={{ busy: true }}
      accessibilityLabel={label}
    >
      <View
        className="flex-row items-center"
        style={{ gap: CELL * 1.5 }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <View className="flex-row items-center" style={{ gap: 2 }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Pulse key={i} time={time} index={i} />
          ))}
        </View>
        <ChangingLine
          key={line}
          line={reduced ? label : line}
          moving={moving}
          time={time}
          lines={lines}
        />
      </View>
    </View>
  );
}
