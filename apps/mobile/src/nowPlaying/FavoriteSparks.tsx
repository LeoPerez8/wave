import { MOTION_MS } from "@wave/core";
import { useEffect, useImperativeHandle, useState, type Ref } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { motionDuration, timingConfig } from "@/motion/motionDuration";

type Props = { color: string; cover?: boolean; ref: Ref<() => void> };

/** Mount the decoration only for the tap. A repeated double-tap restarts the burst. */
export function FavoriteSparks({ color, cover, ref }: Props) {
  const [burst, setBurst] = useState(0);
  const duration = motionDuration(cover ? MOTION_MS.starHold : MOTION_MS.starSparks);
  useImperativeHandle(ref, () => () => setBurst((n) => n + 1), []);
  useEffect(() => {
    if (!burst) return;
    const timer = setTimeout(() => setBurst(0), duration);
    return () => clearTimeout(timer);
  }, [burst, duration]);
  return burst ? <Rays key={burst} color={color} cover={cover} duration={duration} /> : null;
}

/** A single transform expands all rays together, centred on the star. */
function Rays({ color, cover, duration }: Omit<Props, "ref"> & { duration: number }) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(withTiming(1, timingConfig(duration)));
  }, [duration, progress]);
  const style = useAnimatedStyle(() => {
    const t = progress.get();
    return { opacity: Math.min(1, 5 * t, 2 * (1 - t)), transform: [{ scale: 0.35 + 0.65 * t }] };
  });
  const count = cover ? 15 : 5;
  const length = cover ? 13 : 9;
  return (
    <Animated.View
      className="absolute inset-0 items-center justify-center"
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      style={style}
    >
      {Array.from({ length: count }, (_, i) => {
        const angle = (i * 2 * Math.PI) / count;
        const distance = cover ? 75 + (i % 3) * 18 : 32;
        return (
          <View
            key={i}
            className="absolute rounded-full"
            style={{
              width: 3,
              height: length,
              backgroundColor: color,
              transform: [
                { translateX: distance * Math.sin(angle) },
                { translateY: -distance * Math.cos(angle) },
                { rotate: angle + "rad" },
              ],
            }}
          />
        );
      })}
    </Animated.View>
  );
}
