import IconCheck from "@tabler/icons-react-native/IconCheck";
import { ICON, MOTION_MS } from "@wave/core";
import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import type { PressStyle } from "@/motion/Press";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { useThemeColor } from "@/theme/useThemeColor";

/** A filter pill's drawn height; its touch target reaches 48dp through slop. */
export const FILTER_PILL_HEIGHT = CELL * 4;

/** The slop above and below a filter pill that makes its touch target 48dp. */
export const FILTER_PILL_SLOP = (48 - FILTER_PILL_HEIGHT) / 2;
/** The row space a selected check reveals, including its label gap. */
export const FILTER_PILL_CHECK_WIDTH = ICON.small.size + CELL / 2;
const PILL_EASE = Easing.out(Easing.cubic);

/** A filter pill sized to its label, announced as a button with its selected state. */
export function FilterPill({
  label,
  selected,
  onPress,
  style,
  appearance = "default",
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  style?: PressStyle;
  /** Search and Discography use neutral fills. Only multi-select Search adds an accent check. */
  appearance?: "default" | "search" | "discography";
}) {
  const [accent, active] = useThemeColor(["accent", "separator"]);
  const [fill, foreground, secondary, onAccent] = useThemeColor([
    "fill",
    "foreground",
    "secondary",
    "on-accent",
  ]);
  const neutral = appearance !== "default";
  const reduced = useReducedMotion();
  const progress = useSharedValue(selected ? 1 : 0);
  useEffect(() => {
    progress.set(
      withTiming(selected ? 1 : 0, {
        ...timingConfig(reduced ? 0 : motionDuration(MOTION_MS.tabSwitch)),
        easing: PILL_EASE,
      }),
    );
  }, [progress, reduced, selected]);
  const background = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.get(), [0, 1], [fill, neutral ? active : accent]),
  }));
  const ink = useAnimatedStyle(() => ({
    color: interpolateColor(progress.get(), [0, 1], [secondary, neutral ? foreground : onAccent]),
  }));
  const checkMotion = useAnimatedStyle(() => ({
    width: FILTER_PILL_CHECK_WIDTH * progress.get(),
    opacity: progress.get(),
  }));
  return (
    <TextButton
      variant="pill"
      tone={neutral ? "secondary" : "primary"}
      label={label}
      accessibilityLabel={label}
      selected={selected}
      onPress={onPress}
      hitSlop={{ top: FILTER_PILL_SLOP, bottom: FILTER_PILL_SLOP }}
      style={[
        { minHeight: FILTER_PILL_HEIGHT, paddingHorizontal: neutral ? CELL : CELL * 1.5 },
        background as unknown as PressStyle,
        style,
      ]}
    >
      {(color) => (
        <View className="flex-row items-center">
          {appearance !== "discography" && (
            <Animated.View style={[{ height: ICON.small.size, overflow: "hidden" }, checkMotion]}>
              <IconCheck
                size={ICON.small.size}
                color={neutral ? accent : selected ? color : secondary}
                strokeWidth={ICON.small.stroke}
              />
            </Animated.View>
          )}
          <Text variant="footnote" weight={500} tone="none" animated style={[{ color }, ink]}>
            {label}
          </Text>
        </View>
      )}
    </TextButton>
  );
}
