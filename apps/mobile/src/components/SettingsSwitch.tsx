import { SWITCH_COLOURS } from "@wave/core";
import { Switch } from "react-native";

import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

import { CELL } from "@/catalog/grid";
import { SettingsRow } from "./SettingsRow";

/**
 * Settings' switch: a label, then the switch in Core's switch tokens (`SWITCH_COLOURS`), whose
 * off thumb stands out on every ground. The whole row toggles it, and screen readers hear the
 * row as one switch with its state; the native switch inside stays out of their way.
 */
export function SettingsSwitch({
  label,
  line,
  value,
  onValueChange,
  disabled = false,
}: {
  label: string;
  /** Under the label, in the secondary tone; screen readers hear it as the switch's hint. */
  line?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const [onTrack, offTrack, onThumb, offThumb] = useThemeColor([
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
      <SettingsRow
        label={label}
        line={line}
        lineHidden
        gap={CELL * 2}
        trailing={
          <Switch
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            value={value}
            disabled={disabled}
            onValueChange={onValueChange}
            trackColor={{ false: offTrack, true: onTrack }}
            thumbColor={value ? onThumb : offThumb}
          />
        }
      />
    </Press>
  );
}
