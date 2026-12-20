import { SWITCH_COLOURS } from "@wave/core";
import type { ReactNode } from "react";
import { Switch } from "react-native";

import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

/**
 * A switch row's press: the whole row toggles the switch, and screen readers hear the row as one
 * switch with its state, its line as the hint. [children] lays the row out around [control], the
 * switch in Core's switch tokens (`SWITCH_COLOURS`), whose off thumb stands out on every ground;
 * the native switch stays out of screen readers' way. Settings' switches and a card's draw on it.
 */
export function SwitchPress({
  label,
  line,
  value,
  onValueChange,
  disabled = false,
  children,
}: {
  label: string;
  line?: string | undefined;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  children: (control: ReactNode) => ReactNode;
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
      {children(
        <Switch
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          value={value}
          disabled={disabled}
          onValueChange={onValueChange}
          trackColor={{ false: offTrack, true: onTrack }}
          thumbColor={value ? onThumb : offThumb}
        />,
      )}
    </Press>
  );
}
