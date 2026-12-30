import { Children, useState, type ReactNode } from "react";
import { View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { useSharedValue, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

export function ShowStack({ children, width }: { children: ReactNode; width: number }) {
  const cards = Children.toArray(children);
  const [cursor, setCursor] = useState(0);
  const offset = useSharedValue(0);
  const busy = useSharedValue(false);
  const size = cards.length;
  const next = () => {
    setCursor((i) => (i + 1) % size);
    offset.set(0);
    busy.set(false);
  };
  const pan = usePanGesture({
    enabled: size > 1,
    activeOffsetX: [-8, 8],
    failOffsetY: [-10, 10],
    onUpdate: (event) => {
      "worklet";
      if (!busy.get()) offset.set(event.translationX);
    },
    onDeactivate: (event) => {
      "worklet";
      if (busy.get()) return;
      if (event.canceled || Math.abs(event.translationX) < width * 0.17) {
        offset.set(withTiming(0, { duration: 160 }));
        return;
      }
      busy.set(true);
      offset.set(
        withTiming(Math.sign(event.translationX) * (width + 40), { duration: 175 }, (finished) => {
          if (finished) scheduleOnRN(next);
          else busy.set(false);
        }),
      );
    },
  });
  const front = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }));
  const count = Math.min(size, 3);
  return (
    <GestureDetector gesture={pan}>
      <View style={{ width, paddingTop: (count - 1) * 10 }}>
        {Array.from({ length: count }, (_, i) => {
          const layer = count - 1 - i;
          const index = (cursor + layer) % size;
          return (
            <Animated.View
              key={index}
              accessibilityElementsHidden={layer !== 0}
              importantForAccessibility={layer ? "no-hide-descendants" : "auto"}
              pointerEvents={layer ? "none" : "auto"}
              style={
                layer
                  ? {
                      position: "absolute",
                      top: (count - 1 - layer) * 10,
                      left: 0,
                      width,
                      transform: [{ scaleX: 1 - layer * 0.065 }],
                      opacity: 1 - layer * 0.26,
                    }
                  : front
              }
            >
              {cards[index]}
            </Animated.View>
          );
        })}
      </View>
    </GestureDetector>
  );
}
