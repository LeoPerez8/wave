import { Pressable, Switch, Text } from "react-native";

import { grid } from "@/catalog/grid";
import { useThemeColor } from "@/theme/useThemeColor";

/**
 * Settings' switch: a label, then the switch in the theme's colours; also its accessible name.
 * Prototype for #1681: the whole row toggles and reads as one switch, and the off state draws
 * its track in the tertiary tone with a secondary thumb so it shows on the ground.
 */
export function SettingsSwitch({
  label,
  value,
  onValueChange,
  disabled = false,
}: {
  label: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const accent = useThemeColor("accent");
  const tertiary = useThemeColor("tertiary");
  const secondary = useThemeColor("secondary");
  const surface = useThemeColor("surface");
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      className="flex-row items-center"
      style={{ minHeight: grid.row }}
    >
      <Text className="flex-1 font-sans text-title3 font-normal text-foreground">{label}</Text>
      <Switch
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
        trackColor={{ false: tertiary, true: accent }}
        thumbColor={value ? surface : secondary}
      />
    </Pressable>
  );
}
