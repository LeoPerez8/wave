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

/**
 * Search's filter pill (#1815), sized to its label: filled in the accent with a check mark while
 * on, so it doesn't rely on colour alone, and announced as a button with its selected state.
 */
export function FilterPill({
  label,
  selected,
  onPress,
  style,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const accent = useThemeColor("accent");
  return (
    <TextButton
      variant="pill"
      tone="secondary"
      label={label}
      accessibilityLabel={label}
      selected={selected}
      onPress={onPress}
      hitSlop={{ top: FILTER_PILL_SLOP, bottom: FILTER_PILL_SLOP }}
      style={[{ minHeight: FILTER_PILL_HEIGHT, paddingHorizontal: CELL * 1.5 }, style]}
    >
      {(color) => (
        <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
          {selected && (
            <IconCheck size={ICON.small.size} color={accent} strokeWidth={ICON.small.stroke} />
          )}
          <Text variant="footnote" weight={500} tone="none" style={{ color }}>
            {label}
          </Text>
        </View>
      )}
    </TextButton>
  );
}
