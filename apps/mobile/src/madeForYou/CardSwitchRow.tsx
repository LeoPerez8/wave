import { ICON, SWITCH_COLOURS } from "@wave/core";
import { Switch, View } from "react-native";

import { CELL, grid } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { Text } from "@/components/Text";
import { Press } from "@/motion/Press";
import type { ActionIcon } from "@/playback/actionIcons";
import { useThemeColor } from "@/theme/useThemeColor";

/**
 * A card's switch row: an optional icon (a menu's rows have one), the label with a line under it
 * where one says why it can't switch, and the switch in Core's switch tokens. The whole row
 * toggles it; screen readers hear one switch with its state.
 */
export function CardSwitchRow({
  icon: Icon,
  label,
  line,
  value,
  onValueChange,
  disabled = false,
  divider = true,
}: {
  icon?: ActionIcon | undefined;
  label: string;
  line?: string | undefined;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  divider?: boolean;
}) {
  const [tone, onTrack, offTrack, onThumb, offThumb] = useThemeColor([
    "foreground",
    SWITCH_COLOURS.on.track,
    SWITCH_COLOURS.off.track,
    SWITCH_COLOURS.on.thumb,
    SWITCH_COLOURS.off.thumb,
  ]);
  return (
    <Press
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={line}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      haptic="selection"
    >
      <View
        className="flex-row items-center"
        style={{ minHeight: grid.row, gap: CELL * 1.5, opacity: disabled ? 0.5 : 1 }}
      >
        {Icon !== undefined && (
          <Icon size={ICON.menu.size} color={tone} strokeWidth={ICON.menu.stroke} />
        )}
        <View className="flex-1" style={{ paddingVertical: CELL / 2 }}>
          <Text variant="body">{label}</Text>
          {line !== undefined && (
            <Text variant="footnote" tone="secondary">
              {line}
            </Text>
          )}
        </View>
        <Switch
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          value={value}
          disabled={disabled}
          onValueChange={onValueChange}
          trackColor={{ false: offTrack, true: onTrack }}
          thumbColor={value ? onThumb : offThumb}
        />
      </View>
      {divider && (
        <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
          <Hairline />
        </View>
      )}
    </Press>
  );
}
