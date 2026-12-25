import type { ReactNode } from "react";

import { countInteraction } from "@/lib/interactionCounts";
import { Press } from "@/motion/Press";

import { ThemedSwitch } from "./ThemedSwitch";

/**
 * A switch row's press: the whole row toggles the switch, and screen readers hear the row as one
 * switch with its state, its line as the hint. [children] lays the row out around [control], the
 * native switch, which stays out of screen readers' way. Settings' switches and a card's draw on it.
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
  return (
    <Press
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={line}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => {
        countInteraction("switch");
        onValueChange(!value);
      }}
      haptic="selection"
    >
      {children(
        <ThemedSwitch
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          value={value}
          disabled={disabled}
          onValueChange={onValueChange}
        />,
      )}
    </Press>
  );
}
