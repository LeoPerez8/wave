import IconCheck from "@tabler/icons-react-native/IconCheck";
import { ICON } from "@wave/core";
import type { StyleProp, ViewStyle } from "react-native";
import { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useThemeColor } from "@/theme/useThemeColor";

/** A filter pill's drawn height; its touch target reaches 48dp through slop. */
export const FILTER_PILL_HEIGHT = CELL * 4;

/** The slop above and below a filter pill that makes its touch target 48dp. */
export const FILTER_PILL_SLOP = (48 - FILTER_PILL_HEIGHT) / 2;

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
  style?: StyleProp<ViewStyle>;
  /** Search and Discography use neutral fills. Only multi-select Search adds an accent check. */
  appearance?: "default" | "search" | "discography";
}) {
  const [accent, active] = useThemeColor(["accent", "separator"]);
  const neutral = appearance !== "default";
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
        neutral && selected && { backgroundColor: active },
        style,
      ]}
    >
      {(color) => (
        <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
          {selected && appearance !== "discography" && (
            <IconCheck
              size={ICON.small.size}
              color={neutral ? accent : color}
              strokeWidth={ICON.small.stroke}
            />
          )}
          <Text variant="footnote" weight={500} tone="none" style={{ color }}>
            {label}
          </Text>
        </View>
      )}
    </TextButton>
  );
}
