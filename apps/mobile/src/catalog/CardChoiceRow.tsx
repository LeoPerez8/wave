import IconCheck from "@tabler/icons-react-native/IconCheck";
import { ICON } from "@wave/core";
import { View } from "react-native";

import { Text } from "@/components/Text";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

import { CELL, grid } from "./grid";
import { Hairline } from "./Hairline";

/** A card or menu choice row with a check cell reserved on every row. */
export function CardChoiceRow({
  label,
  onPress,
  selected = false,
  divider = true,
  highlighted = false,
  destructive = false,
}: {
  label: string;
  onPress: () => void;
  selected?: boolean;
  divider?: boolean;
  highlighted?: boolean;
  destructive?: boolean;
}) {
  const accent = useThemeColor("accent");
  return (
    <Press
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      haptic="selection"
      highlighted={highlighted}
    >
      <View className="flex-row items-center" style={{ minHeight: grid.row, gap: CELL }}>
        <View className="flex-1" style={{ paddingVertical: CELL / 2 }}>
          <Text variant="body" tone={destructive ? "destructive" : "foreground"}>
            {label}
          </Text>
        </View>
        <View style={{ width: ICON.settings.size, alignItems: "center" }}>
          {selected && (
            <IconCheck size={ICON.settings.size} color={accent} strokeWidth={ICON.menu.stroke} />
          )}
        </View>
      </View>
      {divider && (
        <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
          <Hairline />
        </View>
      )}
    </Press>
  );
}
