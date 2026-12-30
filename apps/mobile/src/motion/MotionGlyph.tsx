import { useEffect, useRef, useState, type ComponentType } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { motionDuration, timingConfig, useReducedMotion } from "./motionDuration";
import { scheduleWhenFree } from "../lib/backgroundWorkTurns";

type IconProps = { size?: number; color?: string; strokeWidth?: number };
type Glyph = {
  readonly icon: ComponentType<IconProps>;
  readonly color: string;
  readonly opacity: number;
};

function OutgoingGlyph({
  glyph,
  progress,
  size,
  strokeWidth,
}: {
  glyph: Glyph;
  progress: SharedValue<number>;
  size: number;
  strokeWidth?: number;
}) {
  const style = useAnimatedStyle(() => ({ opacity: glyph.opacity * (1 - progress.get()) }));
  const Icon = glyph.icon;
  return (
    <Animated.View style={[{ position: "absolute" }, style]}>
      <Icon size={size} color={glyph.color} strokeWidth={strokeWidth} />
    </Animated.View>
  );
}

/** Crossfades a changed control glyph or ink in place, keeping its button bounds steady. */
export function MotionGlyph({
  icon: Icon,
  size,
  color,
  strokeWidth,
}: {
  icon: ComponentType<IconProps>;
  size: number;
  color: string;
  strokeWidth?: number;
}) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(1);
  const previous = useRef({ icon: Icon, color });
  const outgoingRef = useRef<readonly Glyph[]>([]);
  const [outgoing, setOutgoing] = useState<readonly Glyph[]>([]);

  useEffect(() => {
    const clearReducedLayers = (): (() => void) | undefined => {
      if (outgoingRef.current.length === 0) return undefined;
      outgoingRef.current = [];
      return scheduleWhenFree(() => setOutgoing([]), "Motion glyph cleanup");
    };
    const before = previous.current;
    if (before.icon === Icon && before.color === color) {
      if (reduced) {
        progress.set(1);
        return clearReducedLayers();
      }
      return;
    }
    previous.current = { icon: Icon, color };

    const duration = reduced ? 0 : motionDuration(180);
    if (duration === 0) {
      progress.set(1);
      return clearReducedLayers();
    }

    // Keep the currently visible blend as weighted glyph snapshots if another change interrupts.
    const at = progress.get();
    const layers = [
      ...outgoingRef.current.map((glyph) => ({ ...glyph, opacity: glyph.opacity * (1 - at) })),
      { ...before, opacity: at },
    ].filter((glyph) => glyph.opacity > 0.01);
    outgoingRef.current = layers;
    setOutgoing(layers);
    progress.set(0);
    progress.set(
      withTiming(1, {
        ...timingConfig(duration),
        easing: Easing.out(Easing.exp),
      }),
    );

    const timer = setTimeout(() => {
      outgoingRef.current = [];
      setOutgoing([]);
    }, duration);
    return () => clearTimeout(timer);
  }, [Icon, color, progress, reduced]);

  const incomingStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ scale: 0.86 + progress.get() * 0.14 }],
  }));
  const visibleOutgoing = reduced ? [] : outgoing;

  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      {visibleOutgoing.map((glyph, index) => (
        <OutgoingGlyph
          key={index}
          glyph={glyph}
          progress={progress}
          size={size}
          strokeWidth={strokeWidth}
        />
      ))}
      <Animated.View style={incomingStyle}>
        <Icon size={size} color={color} strokeWidth={strokeWidth} />
      </Animated.View>
    </View>
  );
}
