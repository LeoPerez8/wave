import { RADIUS } from "@wave/core";
import { useCallback, useLayoutEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useReducedMotion, timingConfig } from "@/motion/motionDuration";
import { useThemeColor } from "@/theme/useThemeColor";

const REVEAL = 7;

/** Mount only the ticket being read and the next two behind it. */
export function ShowStack({
  size,
  width,
  children,
}: {
  size: number;
  width: number;
  children: (index: number, next: () => void) => ReactNode;
}) {
  const reduced = useReducedMotion();
  const [cursor, setCursor] = useState(0);
  const offset = useSharedValue(0);
  const busy = useSharedValue(false);
  const next = useCallback(() => setCursor((i) => (i + 1) % size), [size]);
  // Reset the outgoing transform only once the new ticket is on top.
  useLayoutEffect(() => {
    offset.set(0);
    busy.set(false);
  }, [cursor, offset, busy]);
  const pan = usePanGesture({
    enabled: size > 1,
    activeOffsetX: [-8, 8],
    failOffsetY: [-10, 10],
    onUpdate: (event) => {
      "worklet";
      if (!busy.get() && !reduced) offset.set(event.translationX);
    },
    onDeactivate: (event) => {
      "worklet";
      if (busy.get()) return;
      if (event.canceled || Math.abs(event.translationX) < width * 0.17) {
        if (!reduced) offset.set(withTiming(0, timingConfig(160)));
        return;
      }
      busy.set(true);
      if (reduced) {
        scheduleOnRN(next);
        return;
      }
      offset.set(
        withTiming(Math.sign(event.translationX) * (width + 40), timingConfig(175), (finished) => {
          if (finished) scheduleOnRN(next);
          else {
            busy.set(false);
            offset.set(0);
          }
        }),
      );
    },
  });
  const front = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }));
  const count = Math.min(size, 3);
  return (
    <GestureDetector gesture={pan}>
      <View style={{ width, overflow: "hidden", paddingTop: (count - 1) * REVEAL }}>
        {Array.from({ length: count }, (_, i) => {
          const layer = count - 1 - i;
          const index = (cursor + layer) % size;
          // Keep the front link in place when its contents change so TalkBack retains focus.
          return layer === 0 ? (
            <Animated.View key={layer} style={front}>
              {children(index, next)}
            </Animated.View>
          ) : (
            <BackTicket key={layer} layer={layer} count={count} width={width} offset={offset}>
              {children(index, next)}
            </BackTicket>
          );
        })}
      </View>
    </GestureDetector>
  );
}

/** Each rear ticket moves forward one position as the top one leaves. */
function BackTicket({
  layer,
  count,
  width,
  offset,
  children,
}: {
  layer: number;
  count: number;
  width: number;
  offset: SharedValue<number>;
  children: ReactNode;
}) {
  const ground = useThemeColor("background");
  const progress = () => {
    "worklet";
    return Math.min(1, Math.abs(offset.get()) / width);
  };
  const position = useAnimatedStyle(() => {
    const lift = progress();
    return { transform: [{ translateY: lift * REVEAL }, { scaleX: 1 - (layer - lift) * 0.065 }] };
  });
  const shade = useAnimatedStyle(() => ({ opacity: (layer - progress()) * 0.19 }));
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          top: (count - 1 - layer) * REVEAL,
          left: 0,
          bottom: 0,
          overflow: "hidden",
          borderRadius: RADIUS.recap,
          width,
          backgroundColor: ground,
        },
        position,
      ]}
    >
      {children}
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: ground }, shade]} />
    </Animated.View>
  );
}
