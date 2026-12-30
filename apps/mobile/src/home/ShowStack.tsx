import { useCallback, useLayoutEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { useSharedValue, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useReducedMotion, timingConfig } from "@/motion/motionDuration";
import { useThemeColor } from "@/theme/useThemeColor";

const REVEAL = 7;

/** Mount only the ticket being read and the next two behind it. */
export function ShowStack({
  ids,
  width,
  children,
}: {
  ids: readonly string[];
  width: number;
  children: (index: number, next: () => void) => ReactNode;
}) {
  const ground = useThemeColor("background");
  const reduced = useReducedMotion();
  const [cursor, setCursor] = useState(0);
  const offset = useSharedValue(0);
  const busy = useSharedValue(false);
  const size = ids.length;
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
      <View style={{ width, paddingTop: (count - 1) * REVEAL }}>
        {Array.from({ length: count }, (_, i) => {
          const layer = count - 1 - i;
          const index = (cursor + layer) % size;
          return (
            <Animated.View
              key={ids[index]}
              accessibilityElementsHidden={layer !== 0}
              importantForAccessibility={layer ? "no-hide-descendants" : "auto"}
              pointerEvents={layer ? "none" : "auto"}
              style={
                layer
                  ? {
                      position: "absolute",
                      top: (count - 1 - layer) * REVEAL,
                      left: 0,
                      bottom: 0,
                      overflow: "hidden",
                      borderRadius: 16,
                      width,
                      transform: [{ scaleX: 1 - layer * 0.065 }],
                      backgroundColor: ground,
                    }
                  : front
              }
            >
              {children(index, next)}
              {layer > 0 && (
                <View
                  pointerEvents="none"
                  style={[
                    StyleSheet.absoluteFill,
                    { backgroundColor: ground, opacity: layer * 0.19 },
                  ]}
                />
              )}
            </Animated.View>
          );
        })}
      </View>
    </GestureDetector>
  );
}
