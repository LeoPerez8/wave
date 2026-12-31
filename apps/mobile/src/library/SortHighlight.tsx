import { MOTION_MS } from "@wave/core";
import { View } from "react-native";
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { Text } from "@/components/Text";
import { ENTRY } from "@/motion/entry";
import { motionDuration, timingConfig } from "@/motion/motionDuration";
import { useThemeColor } from "@/theme/useThemeColor";

import { highlightBetween, highlightOn, type SortTarget } from "./sortSlide";

/**
 * The Sort card's one highlight, sliding to the choice [aim] names. It carries every pill's word in
 * the ground's colour and shows only what it lies over, so the ink changes exactly where it passes.
 */
export function SortHighlight({
  targets,
  words,
  aim,
  start,
}: {
  targets: readonly SortTarget[];
  /** Each choice's word, null for a row. */
  words: readonly (string | null)[];
  aim: SharedValue<number>;
  /** The choice it first lies on. */
  start: number;
}) {
  const ground = useThemeColor("background");
  const from = useSharedValue(highlightOn(targets[start]));
  const to = useSharedValue(highlightOn(targets[start]));
  const progress = useSharedValue(1);
  const timing = { ...timingConfig(motionDuration(MOTION_MS.tabSwitch)), easing: ENTRY.ease };
  useAnimatedReaction(
    () => aim.get(),
    (index, before) => {
      if (index === (before ?? start)) return;
      from.set(highlightBetween(from.get(), to.get(), progress.get()));
      to.set(highlightOn(targets[index]));
      progress.set(0);
      progress.set(withTiming(1, timing));
    },
  );
  const frame = useAnimatedStyle(() => {
    const box = highlightBetween(from.get(), to.get(), progress.get());
    return {
      width: box.width,
      height: box.height,
      opacity: box.opacity,
      transform: [{ translateX: box.x }, { translateY: box.y }],
    };
  });
  const still = useAnimatedStyle(() => {
    const box = highlightBetween(from.get(), to.get(), progress.get());
    return { transform: [{ translateX: -box.x }, { translateY: -box.y }] };
  });
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute left-0 top-0 overflow-hidden rounded-full bg-foreground"
      style={frame}
    >
      <Animated.View className="absolute left-0 top-0" style={still}>
        {targets.map(({ rect }, index) => {
          const word = words[index];
          return word == null ? null : (
            <View
              key={index}
              className="absolute items-center justify-center"
              style={{
                left: rect.left,
                top: rect.top,
                width: rect.right - rect.left,
                height: rect.bottom - rect.top,
              }}
            >
              <Text
                variant="footnote"
                weight={500}
                tone="none"
                style={{ color: ground }}
                numberOfLines={1}
              >
                {word}
              </Text>
            </View>
          );
        })}
      </Animated.View>
    </Animated.View>
  );
}
