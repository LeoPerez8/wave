import IconCheck from "@tabler/icons-react-native/IconCheck";
import { ICON } from "@wave/core";
import { useEffect } from "react";
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type WithTimingConfig,
} from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import type { PressStyle } from "@/motion/Press";
import { useReducedMotion } from "@/motion/motionDuration";
import { useThemeColor } from "@/theme/useThemeColor";
import { selectionTiming } from "./selectionTiming";

/** A filter pill's drawn height; its touch target reaches 48dp through slop. */
export const FILTER_PILL_HEIGHT = CELL * 4;

/** The slop above and below a filter pill that makes its touch target 48dp. */
export const FILTER_PILL_SLOP = (48 - FILTER_PILL_HEIGHT) / 2;
/** The room the check always has, with its label gap: choosing a pill never changes its width. */
const CHECK_WIDTH = ICON.small.size + CELL / 2;
const PILL_EASE = Easing.out(Easing.cubic);

/** A filter pill sized to its label, announced as a button with its selected state. */
export function FilterPill({
  label,
  selected,
  onPress,
  style,
  appearance = "default",
  timing,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  style?: PressStyle;
  /** Search and Discography use neutral fills. Only multi-select Search adds an accent check. */
  appearance?: "default" | "search" | "discography";
  /** The clock of what moves with the pill, in place of its own. */
  timing?: WithTimingConfig;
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
    progress.set(withTiming(selected ? 1 : 0, timing ?? selectionTiming(reduced, PILL_EASE)));
  }, [progress, reduced, selected, timing]);
  const background = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.get(), [0, 1], [fill, neutral ? active : accent]),
  }));
  const ink = useAnimatedStyle(() => ({
    color: interpolateColor(progress.get(), [0, 1], [secondary, neutral ? foreground : onAccent]),
  }));
  const checked = appearance !== "discography";
  /** Without its check the label stands in the middle of the pill. */
  const place = useAnimatedStyle(() => ({
    transform: [{ translateX: checked ? (-CHECK_WIDTH / 2) * (1 - progress.get()) : 0 }],
  }));
  const checkMotion = useAnimatedStyle(() => ({ opacity: progress.get() }));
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
        <Animated.View className="flex-row items-center" style={place}>
          {checked && (
            <Animated.View style={[{ width: CHECK_WIDTH }, checkMotion]}>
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
        </Animated.View>
      )}
    </TextButton>
  );
}
